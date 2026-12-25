import { GIFEncoder, quantize, applyPalette } from './vendor/gifenc.js';
let gif, palette, width, height;
self.onmessage = ({data}) => {
  try {
    if (data.type === 'init') {
      gif = GIFEncoder(); palette = null; width = data.width; height = data.height;
      self.postMessage({type:'ready'});
    } else if (data.type === 'frame') {
      const pixels = new Uint8Array(data.pixels);
      const first = !palette;
      if (first) palette = quantize(pixels, 256);
      gif.writeFrame(applyPalette(pixels, palette), width, height, {palette:first ? palette : undefined, delay:100, repeat:0, dispose:1});
      self.postMessage({type:'frame'});
    } else if (data.type === 'finish') {
      gif.finish();
      const bytes = gif.bytes();
      self.postMessage({type:'done',bytes:bytes.buffer},[bytes.buffer]);
    }
  } catch (error) { self.postMessage({type:'error',message:error.message}); }
};
