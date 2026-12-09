import { Kind, OperationTypeNode, parse, print, visit } from 'graphql';
import type { DocumentNode, FieldNode, ObjectFieldNode, ObjectValueNode, StringValueNode } from 'graphql';

import { assertNever } from '@nzyme/utils/assertNever.js';
import { isPlainObject } from '@nzyme/utils/isPlainObject.js';

/**
 * The start of the line that tells a reader an agent, not the person, wrote a Linear text — the same
 * words as Slack's `SLACK_AGENT_MARKER`, so both channels read alike. Text already holding it is
 * never marked again.
 */
export const LINEAR_AGENT_MARKER = '🤖 AI agent writing on behalf of';

/** Who the marker names. */
export interface AgentAuthor {
    /** The person the agent writes for — the credential's owner. */
    personName: string;
    /** The agent's model, when known. */
    model?: string;
}

/** Arguments of {@link appendAgentMarker}. */
export interface AppendAgentMarkerParams {
    query: string;
    variables: Record<string, unknown> | undefined;
    /**
     * Looks up who the marker names. Called only when some text needs marking, so a query or a
     * mutation with no text costs no lookup; `undefined` leaves the request unchanged.
     */
    resolveAuthor: () => Promise<AgentAuthor | undefined>;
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
    | { kind: 'literal'; node: ObjectFieldNode }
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
 * Appends the agent marker line to every text a mutation writes to Linear — `body` of
 * `commentCreate`/`commentUpdate`, `description` of `issueCreate`/`issueUpdate` (aliased or not) —
 * whether the text is a literal in the document or comes from the variables. An `issueCreate` with no
 * description gets the marker line as its description, so an issue an agent created always says so;
 * an `issueUpdate` without one writes no text and is left alone. Text that already holds
 * {@link LINEAR_AGENT_MARKER} is left as is, so re-sending an update never stacks markers. Queries and
 * a document that does not parse are passed through untouched.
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

    const author = await params.resolveAuthor();
    if (!author) {
        return unchanged;
    }

    const line = formatMarkerLine(author);
    const literals = new Set<ObjectFieldNode>();
    const missingFields = new Map<ObjectValueNode, string>();
    const markedVariables = variables ? structuredClone(variables) : undefined;

    for (const target of targets) {
        switch (target.kind) {
            case 'literal':
                literals.add(target.node);
                break;
            case 'missingField':
                missingFields.set(target.node, target.field);
                break;
            case 'variable': {
                // Two fields can share one variable; the check on the marked copy marks it once.
                const [name, field] = target.path;
                const holder = field == null ? markedVariables : markedVariables?.[name];
                const key = field ?? name;
                if (isPlainObject(holder) && needsMarker(holder[key], target.whenAbsent)) {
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
            const target = findTarget(selection, variables);
            if (target) {
                targets.push(target);
            }
        }
    }

    return targets;
}

/** Where the unmarked text of a mutation field sits, if it is one of the fields that write text. */
function findTarget(field: FieldNode, variables: Record<string, unknown> | undefined): MarkTarget | undefined {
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
        return isPlainObject(holder) && needsMarker(holder[name], whenAbsent)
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
            return needsMarker(text.value.value, whenAbsent) ? { kind: 'literal', node: text } : undefined;
        case Kind.NULL:
            return whenAbsent ? { kind: 'literal', node: text } : undefined;
        case Kind.VARIABLE: {
            const variable = text.value.name.value;
            return variables && needsMarker(variables[variable], whenAbsent)
                ? { kind: 'variable', path: [variable], whenAbsent }
                : undefined;
        }
        default:
            return undefined;
    }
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
        default:
            return undefined;
    }
}

/** Whether `text` should get the marker: unmarked text, or no text at all where that is marked too. */
function needsMarker(text: unknown, whenAbsent: boolean): boolean {
    if (text == null || text === '') {
        return whenAbsent;
    }
    return typeof text === 'string' && !text.includes(LINEAR_AGENT_MARKER);
}

/** The text with the marker line after it, or the line alone when there is no text. */
function withMarker(text: unknown, line: string): string {
    return typeof text === 'string' && text !== '' ? `${text}\n\n${line}` : line;
}

function readLiteral(node: ObjectFieldNode): string | undefined {
    return node.value.kind === Kind.STRING ? node.value.value : undefined;
}

/** A plain string prints the value back exactly; a block string would be re-indented. */
function markerString(value: string): StringValueNode {
    return { kind: Kind.STRING, value, block: false };
}

function formatMarkerLine(author: AgentAuthor): string {
    const model = author.model ? ` (${author.model})` : '';
    return `${LINEAR_AGENT_MARKER} ${author.personName}${model}`;
}
