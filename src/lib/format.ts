// Persian-digit number formatting, shared by admin and public pages.
// Lives here (not in components/sofreh) so importing it never drags the
// board/item art into a bundle that only needs numbers.
export const fa = (n: number) => n.toLocaleString("fa-IR")
