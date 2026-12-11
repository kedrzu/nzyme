/**
 * `name` with `-<suffix>` inserted before its extension (`report.pdf` → `report-F1.pdf`), or appended
 * when it has none — telling apart files that would otherwise share a name in one directory.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function insertFileNameSuffix(name: string, suffix: string): string {
    const dot = name.lastIndexOf('.');
    return dot > 0 ? `${name.slice(0, dot)}-${suffix}${name.slice(dot)}` : `${name}-${suffix}`;
}
