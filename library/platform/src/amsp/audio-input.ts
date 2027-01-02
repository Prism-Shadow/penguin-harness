/** Validate inline audio without decoding another copy of the clip. Accept unpadded base64. */
export function audioBase64(raw: string): string | null {
  const data = raw.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  if (data.length % 4 === 1 || (data.endsWith("=") && data.length % 4 !== 0)) return null;
  return data;
}
