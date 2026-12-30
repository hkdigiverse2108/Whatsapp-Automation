/** Read phone entries locally. Only the number chosen for chat goes to the bridge. */
export async function phoneEntries(file: File) {
  if (!file.name.toLowerCase().endsWith(".vcf") || file.size > 8 * 1024 * 1024)
    throw Error("Select a .vcf file up to 8 MB.");
  const text = (await file.text()).replace(/\r?\n[ \t]/g, "");
  const entries = new Map<
    string,
    { id: string; phone: string; name: string }
  >();
  for (const block of text.split(/BEGIN:VCARD/i).slice(1)) {
    const lines = block.split(/END:VCARD/i)[0].split(/\r?\n/);
    const name = (lines.find((x) => /^FN[;:]/i.test(x)) || "")
      .replace(/^[^:]*:/, "")
      .replace(/\\([,;])/g, "$1")
      .trim();
    for (const line of lines) {
      if (!/^(?:item\d+\.)?TEL[;:]/i.test(line)) continue;
      const phone = line
        .replace(/^[^:]*:(?:tel:)?/i, "")
        .trim()
        .replace(/[ .()-]/g, "");
      if (!/^\+?\d{8,15}$/.test(phone)) continue;
      entries.set(phone, { id: phone, phone, name: name || phone });
    }
  }
  if (!entries.size) throw Error("No phone numbers found in this vCard.");
  return [...entries.values()];
}
