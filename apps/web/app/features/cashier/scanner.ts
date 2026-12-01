/**
 * Mengenali input scanner USB-HID (keyboard wedge): rentetan karakter cepat lalu Enter.
 * Manusia mengetik jauh lebih lambat dari MAX_GAP_MS antar tombol, jadi ketikan biasa diabaikan.
 */
export const MAX_GAP_MS = 50;
export const MIN_LENGTH = 4;

export function createScanDetector(onScan: (code: string) => void) {
  let buffer = "";
  let last = 0;
  return (key: string, time: number): boolean => {
    if (time - last > MAX_GAP_MS) buffer = "";
    last = time;
    if (key === "Enter") {
      const code = buffer;
      buffer = "";
      if (code.length < MIN_LENGTH) return false;
      onScan(code);
      return true;
    }
    if (key.length === 1) buffer += key;
    return false;
  };
}
