const HIGH_HALF = /[\uD800-\uDBFF]$/;

export function cutWhole(text: string, most: number): string {
  if (text.length <= most) return text;
  const cut = text.slice(0, most);
  return HIGH_HALF.test(cut) ? cut.slice(0, -1) : cut;
}
