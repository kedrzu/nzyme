import { Kind, OperationTypeNode, parse, print, visit } from 'graphql';
import type { DocumentNode, FieldNode, ObjectFieldNode } from 'graphql';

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

/** A text to mark: a string literal in the document, or a string in the variables. */
type MarkTarget = { kind: 'literal'; node: ObjectFieldNode } | { kind: 'variable'; path: VariablePath };

/** A variable holding the text itself, or a variable holding the input object and the text's field in it. */
type VariablePath = [name: string] | [name: string, field: string];

/**
 * Appends the agent marker line to every text a mutation writes to Linear — `body` of
 * `commentCreate`/`commentUpdate`, `description` of `issueCreate`/`issueUpdate` (aliased or not) —
 * whether the text is a literal in the document or comes from the variables. Text that already holds
 * {@link LINEAR_AGENT_MARKER} is left as is, so re-sending an update never stacks markers. Queries, a
 * document that does not parse and fields whose text is absent are passed through untouched.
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
    const markedVariables = variables ? structuredClone(variables) : undefined;

    for (const target of targets) {
        if (target.kind === 'literal') {
            literals.add(target.node);
            continue;
        }

        // Two fields can share one variable; the check on the marked copy marks it once.
        const [name, field] = target.path;
        const holder = field == null ? markedVariables : markedVariables?.[name];
        const key = field ?? name;
        if (isPlainObject(holder) && typeof holder[key] === 'string' && needsMarker(holder[key])) {
            holder[key] = appendLine(holder[key], line);
        }
    }

    const markedQuery =
        literals.size === 0
            ? query
            : print(
                  visit(document, {
                      ObjectField(node) {
                          if (!literals.has(node) || node.value.kind !== Kind.STRING) {
                              return undefined;
                          }
                          // A plain string prints the value back exactly; a block string would be re-indented.
                          return {
                              ...node,
                              value: { kind: Kind.STRING, value: appendLine(node.value.value, line), block: false },
                          };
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

/** The unmarked text a mutation field writes, if it is one of the fields that write text. */
function findTarget(field: FieldNode, variables: Record<string, unknown> | undefined): MarkTarget | undefined {
    const textField = getTextField(field.name.value);
    if (!textField) {
        return undefined;
    }

    const input = field.arguments?.find(argument => argument.name.value === 'input')?.value;
    if (!input) {
        return undefined;
    }

    if (input.kind === Kind.VARIABLE) {
        const path: VariablePath = [input.name.value, textField];
        return needsMarker(readVariable(variables, path)) ? { kind: 'variable', path } : undefined;
    }

    if (input.kind !== Kind.OBJECT) {
        return undefined;
    }

    const text = input.fields.find(objectField => objectField.name.value === textField);
    if (!text) {
        return undefined;
    }

    if (text.value.kind === Kind.STRING) {
        return needsMarker(text.value.value) ? { kind: 'literal', node: text } : undefined;
    }

    if (text.value.kind === Kind.VARIABLE) {
        const path: VariablePath = [text.value.name.value];
        return needsMarker(readVariable(variables, path)) ? { kind: 'variable', path } : undefined;
    }

    return undefined;
}

/** The input field holding the text a mutation writes. `bodyData` (ProseMirror JSON) is never touched. */
function getTextField(mutation: string): string | undefined {
    switch (mutation) {
        case 'commentCreate':
        case 'commentUpdate':
            return 'body';
        case 'issueCreate':
        case 'issueUpdate':
            return 'description';
        default:
            return undefined;
    }
}

function readVariable(variables: Record<string, unknown> | undefined, path: VariablePath): unknown {
    const [name, field] = path;
    const value = variables?.[name];
    if (field == null) {
        return value;
    }
    return isPlainObject(value) ? value[field] : undefined;
}

function needsMarker(text: unknown): boolean {
    return typeof text === 'string' && !text.includes(LINEAR_AGENT_MARKER);
}

function appendLine(text: string, line: string): string {
    return `${text}\n\n${line}`;
}

function formatMarkerLine(author: AgentAuthor): string {
    const model = author.model ? ` (${author.model})` : '';
    return `${LINEAR_AGENT_MARKER} ${author.personName}${model}`;
}
