/**
 * The slice of oxlint's JS-plugin API this package touches.
 *
 * `oxlint` declares all of these itself but exports none of them: its entry point exports
 * `defineConfig` plus config types, `oxlint/plugins-dev` exports only `RuleTester`, and there is no
 * `oxlint/plugins` subpath. A plugin written in TypeScript therefore has to restate the parts it
 * reads. Everything below mirrors oxlint's own declarations (`dist/plugins-dev.d.ts`) narrowed to
 * the members used here, so a mismatch shows up as a type error rather than a silent `undefined`.
 */

/** A plugin module's default export — what oxlint loads from a `jsPlugins` config entry. */
export interface OxlintPlugin {
    /** `name` is the prefix of every rule id this plugin contributes. */
    meta: { name: string };
    /** Keyed by the bare rule name; oxlint publishes each as `<plugin name>/<rule name>`. */
    rules: Record<string, OxlintRule>;
}

export interface OxlintRule {
    meta: OxlintRuleMeta;
    create(context: OxlintRuleContext): OxlintVisitor;
}

export interface OxlintRuleMeta {
    type: 'layout' | 'problem' | 'suggestion';
    docs: { description: string };
    /** Message templates, selected by the `messageId` passed to `report`. */
    messages: Record<string, string>;
    /** JSON Schema of the options array; mandatory once a rule takes options. */
    schema?: object[];
}

export interface OxlintRuleContext {
    /** Absolute path of the file being linted. */
    filename: string;
    /** The rule's options from the config — the array after the severity, `[]` when none. */
    options: readonly unknown[];
    sourceCode: OxlintSourceCode;
    report(diagnostic: OxlintDiagnostic): void;
}

export interface OxlintDiagnostic {
    messageId: string;
    node: OxlintNode;
    /** Values interpolated into the message template's `{{placeholder}}`s. */
    data?: Record<string, string>;
}

export interface OxlintSourceCode {
    /** Innermost scope containing `node`; follow `upper` to reach an outer declaration. */
    getScope(node: OxlintNode): OxlintScope;
    /** Enclosing nodes, outermost (`Program`) first, so the last entry is `node`'s parent. */
    getAncestors(node: OxlintNode): OxlintNode[];
    /**
     * Comments between `node` and the token before it — the only way to read a JSDoc block here,
     * because `getJSDocComment` exists on this object but throws "not supported at present".
     */
    getCommentsBefore(node: OxlintNode): OxlintComment[];
}

export interface OxlintComment {
    /** Body without the delimiters, so a JSDoc block's value starts with `*`. */
    value: string;
}

export interface OxlintScope {
    variables: OxlintVariable[];
    upper: OxlintScope | null;
}

export interface OxlintVariable {
    name: string;
    defs: OxlintDefinition[];
}

/** Closed set of ways a name can be bound, as oxlint's scope manager classifies them. */
export type OxlintDefinitionType =
    | 'CatchClause'
    | 'ClassName'
    | 'FunctionName'
    | 'ImplicitGlobalVariable'
    | 'ImportBinding'
    | 'Parameter'
    | 'Variable';

export interface OxlintDefinition {
    type: OxlintDefinitionType;
    /**
     * The declaring node: a `FunctionDeclaration` for `FunctionName`, a `VariableDeclarator` for
     * `Variable`, an import specifier for `ImportBinding`.
     */
    node: OxlintNode;
    /**
     * The node the JSDoc hangs off, where it differs from `node`: the `VariableDeclaration` for
     * `Variable`, the `ImportDeclaration` for `ImportBinding`. `null` for a `FunctionName`.
     */
    parent: OxlintNode | null;
}

/**
 * Visitor callbacks oxlint invokes while walking a file. Only the node kinds this plugin listens
 * to are declared — oxlint accepts any AST node type as a key.
 */
export interface OxlintVisitor {
    CallExpression?(node: OxlintCallExpression): void;
    ExpressionStatement?(node: OxlintExpressionStatement): void;
    NewExpression?(node: OxlintNewExpression): void;
    Program?(node: OxlintProgram): void;
    JSXOpeningElement?(node: OxlintJsxOpeningElement): void;
    VariableDeclarator?(node: OxlintVariableDeclarator): void;
}

/**
 * Any AST node. Nothing but the discriminant is known in general, so narrow with `isNode` before
 * reading fields.
 */
export interface OxlintNode {
    type: string;
}

/** The node shapes this plugin reads, keyed by their `type` discriminant for `isNode`. */
export interface OxlintNodeTypes {
    AwaitExpression: OxlintAwaitExpression;
    CallExpression: OxlintCallExpression;
    Identifier: OxlintIdentifier;
    ImportDeclaration: OxlintImportDeclaration;
    ImportSpecifier: OxlintImportSpecifier;
    JSXAttribute: OxlintJsxAttribute;
    JSXIdentifier: OxlintJsxIdentifier;
    JSXMemberExpression: OxlintJsxMemberExpression;
    Literal: OxlintLiteral;
    MemberExpression: OxlintMemberExpression;
    ObjectExpression: OxlintObjectExpression;
    Property: OxlintProperty;
    TemplateLiteral: OxlintTemplateLiteral;
    TSTypeReference: OxlintTsTypeReference;
    TSTypeOperator: OxlintTsTypeOperator;
    UnaryExpression: OxlintUnaryExpression;
    VariableDeclaration: OxlintVariableDeclaration;
}

export interface OxlintAwaitExpression {
    type: 'AwaitExpression';
    argument: OxlintNode;
}

export interface OxlintCallExpression {
    type: 'CallExpression';
    callee: OxlintNode;
    arguments: OxlintNode[];
}

export interface OxlintNewExpression {
    type: 'NewExpression';
    callee: OxlintNode;
    arguments: OxlintNode[];
}

export interface OxlintLiteral {
    type: 'Literal';
    /** A string, number, boolean, `null`, `bigint` or `RegExp`, depending on the literal. */
    value: unknown;
}

export interface OxlintTemplateLiteral {
    type: 'TemplateLiteral';
    /** The `${…}` parts; empty for a template with no substitutions. */
    expressions: OxlintNode[];
}

export interface OxlintObjectExpression {
    type: 'ObjectExpression';
    /** `Property` nodes and `SpreadElement`s, in source order. */
    properties: OxlintNode[];
}

export interface OxlintProperty {
    type: 'Property';
    /** An `Identifier` or a `Literal` when not `computed`; any expression when it is. */
    key: OxlintNode;
    value: OxlintNode;
    /** `true` for `[key]: value`. */
    computed: boolean;
}

/**
 * The top-level nodes `no-module-state` walks. Their `type` names several AST kinds each, so they are
 * read through a `switch` on `type` rather than narrowed by `isNode`.
 */
export interface OxlintProgram {
    type: 'Program';
    body: OxlintNode[];
}

export interface OxlintVariableDeclaration {
    type: 'VariableDeclaration';
    /** `const`, `let`, `var`, `using` or `await using`. */
    kind: string;
    declarations: OxlintVariableDeclarator[];
    declare?: boolean;
}

export interface OxlintVariableDeclarator {
    type: 'VariableDeclarator';
    /** An `Identifier`, or an object/array pattern; either may carry a type annotation. */
    id: OxlintNode & { typeAnnotation?: OxlintTsTypeAnnotation | null };
    init: OxlintNode | null;
}

export interface OxlintTsTypeAnnotation {
    type: 'TSTypeAnnotation';
    typeAnnotation: OxlintNode;
}

export interface OxlintTsTypeReference {
    type: 'TSTypeReference';
    /** An `Identifier`, or a `TSQualifiedName` for `A.B`. */
    typeName: OxlintNode;
}

export interface OxlintTsTypeOperator {
    type: 'TSTypeOperator';
    /** `readonly`, `keyof` or `unique`. */
    operator: string;
}

export interface OxlintMemberExpression {
    type: 'MemberExpression';
    object: OxlintNode;
    /** An `Identifier` when not `computed`; any expression when it is. */
    property: OxlintNode;
    computed: boolean;
}

export interface OxlintExpressionStatement {
    type: 'ExpressionStatement';
    expression: OxlintNode;
}

export interface OxlintIdentifier {
    type: 'Identifier';
    name: string;
}

export interface OxlintImportDeclaration {
    type: 'ImportDeclaration';
    /** The string literal after `from`; only its value is ever read, never its node type. */
    source: { value: string };
}

/**
 * Any node whose fields `no-module-state` reads only after a `switch` on `type` told it which kind it
 * holds. Every field is optional, so a read can never claim more than the AST guarantees.
 */
export interface OxlintAnyNode {
    type: string;
    argument?: OxlintNode | null;
    arguments?: OxlintNode[];
    alternate?: OxlintNode | null;
    body?: OxlintNode | OxlintNode[] | null;
    callee?: OxlintNode;
    computed?: boolean;
    consequent?: OxlintNode;
    declaration?: OxlintNode | null;
    declare?: boolean;
    directive?: string | null;
    elements?: (OxlintNode | null)[];
    expression?: OxlintNode;
    expressions?: OxlintNode[];
    key?: OxlintNode;
    left?: OxlintNode;
    object?: OxlintNode;
    properties?: OxlintNode[];
    property?: OxlintNode;
    quasi?: OxlintNode;
    readonly?: boolean;
    right?: OxlintNode;
    static?: boolean;
    superClass?: OxlintNode | null;
    tag?: OxlintNode;
    test?: OxlintNode;
    typeAnnotation?: OxlintNode | null;
    value?: OxlintNode | null;
}

export interface OxlintImportSpecifier {
    type: 'ImportSpecifier';
    /** Name in the target module — an `Identifier`, or a literal for a string-named export. */
    imported: OxlintNode;
}

export interface OxlintUnaryExpression {
    type: 'UnaryExpression';
    operator: string;
    argument: OxlintNode;
}

export interface OxlintJsxOpeningElement {
    type: 'JSXOpeningElement';
    /** `JSXIdentifier`, `JSXMemberExpression` or `JSXNamespacedName`. */
    name: OxlintNode;
    /** `JSXAttribute`s and `JSXSpreadAttribute`s, in source order. */
    attributes: OxlintNode[];
}

export interface OxlintJsxAttribute {
    type: 'JSXAttribute';
    /** A `JSXIdentifier`, or a `JSXNamespacedName` for `xlink:href`. */
    name: OxlintNode;
}

export interface OxlintJsxIdentifier {
    type: 'JSXIdentifier';
    name: string;
}

export interface OxlintJsxMemberExpression {
    type: 'JSXMemberExpression';
}
