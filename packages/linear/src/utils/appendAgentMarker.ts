import { Kind, OperationTypeNode, parse, print, visit } from 'graphql';
import type {
    DocumentNode,
    FieldNode,
    ObjectFieldNode,
    ObjectValueNode,
    OperationDefinitionNode,
    StringValueNode,
} from 'graphql';

import { assertNever } from '@nzyme/utils/assertNever.js';
import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

/** Arguments of {@link appendAgentMarker}. */
export interface AppendAgentMarkerParams {
    query: string;
    variables: Record<string, unknown> | undefined;
    /**
     * The signature line the product signs with, or `undefined` to leave the text alone. Called only
     * when the request writes some text, so a query or a mutation with no text costs no lookup.
     */
    resolveSignature: () => Promise<string | undefined>;
}

/** The request to send: the inputs themselves when nothing was marked. */
export interface AppendAgentMarkerResult {
    query: string;
    variables: Record<string, unknown> | undefined;
}

/**
 * Where a text to mark sits: a string (or `null`) literal in the document, an inline input object
 * missing the field, or a variable.
 */
type MarkTarget =
    | { kind: 'literal'; node: ObjectFieldNode; whenAbsent: boolean }
    | { kind: 'missingField'; node: ObjectValueNode; field: string }
    | { kind: 'variable'; path: VariablePath; whenAbsent: boolean };

/** A variable holding the text itself, or a variable holding the input object and the text's field in it. */
type VariablePath = [name: string] | [name: string, field: string];

/** The input field a mutation writes its text to. */
interface TextField {
    name: string;
    /** Whether a mutation without the text gets the marker as its whole text. */
    whenAbsent: boolean;
}

/**
 * Appends the agent's signature line, after a Markdown horizontal rule, to every text a mutation
 * writes to Linear — `body` of `commentCreate`/`commentUpdate`, `description` of
 * `issueCreate`/`issueUpdate`, `content` of `projectCreate`/`projectUpdate` (aliased or not) — whether
 * the text is a literal in the document or comes from the variables. An `issueCreate` or
 * `projectCreate` with no text gets the signature line alone as its text, so an issue or a project an
 * agent created always says so; an update without one writes no text and is left alone. A project's
 * short `description` is never signed: `content` is its body. Text whose last non-empty line is exactly
 * the signature line is left as is, so re-sending an update never stacks signatures; a signature quoted
 * mid-text, or a different line, does not count. A text taken from a variable's default value in the
 * document is left alone too, since writing the variable would replace that default. Queries and a
 * document that does not parse are passed through untouched.
 * @util
 */
export async function appendAgentMarker(params: AppendAgentMarkerParams): Promise<AppendAgentMarkerResult> {
    const { query, variables } = params;
    const unchanged = { query, variables };

    let document: DocumentNode;
    try {
        document = parse(query);
    } catch {
        return unchanged;
    }

    const targets = collectTargets(document, variables);
    if (targets.length === 0) {
        return unchanged;
    }

    const line = await params.resolveSignature();
    if (line == null) {
        return unchanged;
    }
    const literals = new Set<ObjectFieldNode>();
    const missingFields = new Map<ObjectValueNode, string>();
    const markedVariables = variables ? structuredClone(variables) : undefined;

    for (const target of targets) {
        switch (target.kind) {
            case 'literal':
                if (needsMarker(readLiteral(target.node), target.whenAbsent, line)) {
                    literals.add(target.node);
                }
                break;
            case 'missingField':
                missingFields.set(target.node, target.field);
                break;
            case 'variable': {
                // Two fields can share one variable; the check on the marked copy marks it once.
                const [name, field] = target.path;
                const holder = field == null ? markedVariables : markedVariables?.[name];
                const key = field ?? name;
                if (isPlainObject(holder) && needsMarker(holder[key], target.whenAbsent, line)) {
                    holder[key] = withMarker(holder[key], line);
                }
                break;
            }
            default:
                assertNever(target);
        }
    }

    const markedQuery =
        literals.size === 0 && missingFields.size === 0
            ? query
            : print(
                  visit(document, {
                      ObjectField(node) {
                          if (!literals.has(node)) {
                              return undefined;
                          }
                          return { ...node, value: markerString(withMarker(readLiteral(node), line)) };
                      },
                      ObjectValue: {
                          leave(node) {
                              const field = missingFields.get(node);
                              if (field == null) {
                                  return undefined;
                              }
                              const added: ObjectFieldNode = {
                                  kind: Kind.OBJECT_FIELD,
                                  name: { kind: Kind.NAME, value: field },
                                  value: markerString(line),
                              };
                              return { ...node, fields: [...node.fields, added] };
                          },
                      },
                  }),
              );

    return { query: markedQuery, variables: markedVariables };
}

function collectTargets(document: DocumentNode, variables: Record<string, unknown> | undefined): MarkTarget[] {
    const targets: MarkTarget[] = [];

    for (const definition of document.definitions) {
        if (definition.kind !== Kind.OPERATION_DEFINITION || definition.operation !== OperationTypeNode.MUTATION) {
            continue;
        }

        for (const selection of definition.selectionSet.selections) {
            if (selection.kind !== Kind.FIELD) {
                continue;
            }
            const target = findTarget(selection, definition, variables);
            if (target) {
                targets.push(target);
            }
        }
    }

    return targets;
}

/** Where the text of a mutation field sits, if it is one of the fields that write text. */
function findTarget(
    field: FieldNode,
    operation: OperationDefinitionNode,
    variables: Record<string, unknown> | undefined,
): MarkTarget | undefined {
    const textField = getTextField(field.name.value);
    if (!textField) {
        return undefined;
    }
    const { name, whenAbsent } = textField;

    const input = field.arguments?.find(argument => argument.name.value === 'input')?.value;
    if (!input) {
        return undefined;
    }

    if (input.kind === Kind.VARIABLE) {
        const holder = variables?.[input.name.value];
        return isPlainObject(holder) && writesText(holder[name], whenAbsent)
            ? { kind: 'variable', path: [input.name.value, name], whenAbsent }
            : undefined;
    }

    if (input.kind !== Kind.OBJECT) {
        return undefined;
    }

    const text = input.fields.find(objectField => objectField.name.value === name);
    if (!text) {
        return whenAbsent ? { kind: 'missingField', node: input, field: name } : undefined;
    }

    switch (text.value.kind) {
        case Kind.STRING:
            return writesText(text.value.value, whenAbsent) ? { kind: 'literal', node: text, whenAbsent } : undefined;
        case Kind.NULL:
            return whenAbsent ? { kind: 'literal', node: text, whenAbsent } : undefined;
        case Kind.VARIABLE: {
            const variable = text.value.name.value;
            // An unsent variable with a default takes its text from the document; writing it would drop that text.
            if (!variables || (!Object.hasOwn(variables, variable) && hasDefaultValue(operation, variable))) {
                return undefined;
            }
            return writesText(variables[variable], whenAbsent)
                ? { kind: 'variable', path: [variable], whenAbsent }
                : undefined;
        }
        default:
            return undefined;
    }
}

function hasDefaultValue(operation: OperationDefinitionNode, variable: string): boolean {
    return (
        operation.variableDefinitions?.some(
            definition => definition.variable.name.value === variable && definition.defaultValue != null,
        ) ?? false
    );
}

/** The input field holding the text a mutation writes. `bodyData` (ProseMirror JSON) is never touched. */
function getTextField(mutation: string): TextField | undefined {
    switch (mutation) {
        case 'commentCreate':
        case 'commentUpdate':
            return { name: 'body', whenAbsent: false };
        case 'issueCreate':
            return { name: 'description', whenAbsent: true };
        case 'issueUpdate':
            return { name: 'description', whenAbsent: false };
        case 'projectCreate':
            return { name: 'content', whenAbsent: true };
        case 'projectUpdate':
            return { name: 'content', whenAbsent: false };
        default:
            return undefined;
    }
}

/**
 * Whether the mutation writes a text to sign: a string, or no text at all where that is signed too.
 * Decided before the line is known, so whether it is already signed is left to {@link needsMarker}.
 */
function writesText(text: unknown, whenAbsent: boolean): boolean {
    if (text == null || text === '') {
        return whenAbsent;
    }
    return typeof text === 'string';
}

/** Whether `text` should get `line`: a text to sign that does not already end with it. */
function needsMarker(text: unknown, whenAbsent: boolean, line: string): boolean {
    return writesText(text, whenAbsent) && !(typeof text === 'string' && endsWithLine(text, line));
}

/**
 * Only the last line counts, and only when it is exactly `line`, so a comment quoting another agent's
 * comment, or ending with a forged or different signature, still gets its own.
 */
function endsWithLine(text: string, line: string): boolean {
    const lastLine = text.trimEnd().split('\n').at(-1) ?? '';
    return lastLine.trim() === line.trim();
}

/** The text, a horizontal rule and the signature line; the line alone when there is no text. */
function withMarker(text: unknown, line: string): string {
    return typeof text === 'string' && text !== '' ? `${text}\n\n---\n\n${line}` : line;
}

function readLiteral(node: ObjectFieldNode): string | undefined {
    return node.value.kind === Kind.STRING ? node.value.value : undefined;
}

/** A plain string prints the value back exactly; a block string would be re-indented. */
function markerString(value: string): StringValueNode {
    return { kind: Kind.STRING, value, block: false };
}
