/* Makes a chosen photo one the assistant can read: PNG, JPEG or WebP up to
   4 MB. An iPhone photo is often HEIC or larger than that, so the phone
   redraws it as a smaller JPEG first. The original never leaves the phone. */
const SENDABLE = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_SOURCE_BYTES = 30 * 1024 * 1024;
const SIZES = [[2400, 0.9], [2000, 0.8], [1600, 0.7]]; // longest edge, JPEG quality

const refuse = message => Object.assign(new Error(message), { code: 'invalid-argument' });

/* Some phone pickers leave the type empty, so the file name counts too. */
const isPhoto = file => file.type.startsWith('image/') || /\.(png|jpe?g|webp|heic|heif)$/i.test(file.name);

export async function preparePhoto(file) {
  if (!isPhoto(file)) throw refuse('Little can’t read that kind of file. Attach a photo or screenshot of the schedule, or a CSV or Excel (.xlsx) file.');
  if (!file.size) throw refuse('That photo is empty. Choose a different one.');
  if (file.size > MAX_SOURCE_BYTES) throw refuse('Choose a photo under 30 MB.');
  if (SENDABLE.includes(file.type) && file.size <= MAX_BYTES) return file;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const ink = canvas.getContext('2d', { alpha: false });
    for (const [edge, quality] of SIZES) {
      const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      ink.fillStyle = '#fff';
      ink.fillRect(0, 0, canvas.width, canvas.height);
      ink.drawImage(image, 0, 0, canvas.width, canvas.height);
      const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (jpeg && jpeg.size && jpeg.size <= MAX_BYTES) return jpeg;
    }
  } catch (_error) {
    // Said below in plain words.
  } finally {
    URL.revokeObjectURL(url);
  }
  throw refuse('This device could not open that photo. Try a screenshot of it.');
}
