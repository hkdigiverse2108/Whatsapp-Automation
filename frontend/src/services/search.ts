export const cleanQuery = (v: string) =>
  v.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 100);
export function matches(
  query: string,
  ...fields: (string | number | undefined)[]
) {
  const q = cleanQuery(query).trim().toLocaleLowerCase();
  const digits = q.replace(/\D/g, "");
  return fields.some(
    (f) =>
      String(f ?? "")
        .toLocaleLowerCase()
        .includes(q) ||
      !!(
        digits &&
        /^[+0-9 ().-]+$/.test(q) &&
        String(f ?? "")
          .replace(/\D/g, "")
          .includes(digits)
      ),
  );
}
