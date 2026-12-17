/**
 * A fund's scheme name for drawing: a space before " - " is made a no-break one, so a name that wraps never starts a line
 * with the hyphen ("Axis Bluechip Fund / - Direct Plan" becomes "Axis Bluechip Fund - / Direct Plan"). The data keeps its
 * plain space, and so do the title and the accessible names; this is for what is painted.
 */
export function schemeName(name: string): string {
  return name.replace(/ - /g, '\u00a0- ');
}
