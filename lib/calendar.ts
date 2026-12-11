export const calendarDate = (date: string) => date.replaceAll("-", "");
export const calendarText = (value: string) => value.replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replace(/\r\n|\r|\n/g, "\\n");
export function calendarTime(iso: string) { return iso.replace(/[-:]|\.\d{3}/g, ""); }
export function calendarLine(line: string) {
  const encoder = new TextEncoder();
  let bytes = 0, output = "";
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) { output += "\r\n "; bytes = 1; }
    output += character; bytes += size;
  }
  return output;
}
