// Retired colour values for migration only — not paint colours.
// Series colours the palette has had and no longer has (design 6.1). A layout saved while one was current holds its hex,
// and the settings and the "next free colour" both match by value, so such a layout is moved to the colour that took its
// place. These are retired values, not live colours: the live ones are the `--series-*` tokens.
const SUPERSEDED: Readonly<Record<string, number>> = {
  // Slot 1, Steel.
  '#6e9bd1': 0,
  // Slot 2, Copper.
  '#c97b4e': 1,
  // Slot 4, Ice, then Jade.
  '#8fc1cf': 3,
  '#3fb290': 3,
};

/** The slot (0 to 3) of the palette that took the place of a retired series colour, or `null` for any other colour. */
export function supersededSlot(colour: string): number | null {
  return SUPERSEDED[colour.toLowerCase()] ?? null;
}
