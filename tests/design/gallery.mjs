// Only the archived comparison with the known fictional dataset is accepted.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const checksum='97b82800ebd0dcaeca7c46da74b23db1d1a9ca3752d8a66f69d906ece3a31f07';

export function packageGallery(input,output) {
  if (!input) return [];
  const pages=JSON.parse(fs.readFileSync(new URL('gallery.json',import.meta.url),'utf8'));
  const artifact=fs.readFileSync(input);
  if(createHash('sha256').update(artifact).digest('hex')!==checksum) throw Error('Unknown comparison archive');
  const html=artifact.toString('utf8');
  function read(key) {
    const marker='const '+key+'=';
    const start=html.indexOf(marker)+marker.length;
    return JSON.parse(html.slice(start,html.indexOf(';\n',start)));
  }
  const shots=read('shots'), files=read('files');
  const dir=path.join(path.dirname(output),'gallery');
  fs.mkdirSync(dir,{recursive:true});
  if(fs.lstatSync(dir).isSymbolicLink()) throw Error('Refusing a linked gallery');
  const images=files.map((file,i)=>{
    const png=Buffer.from(file,'base64');
    if(png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a') throw Error('Invalid gallery file');
    const src='gallery/'+i+'.png';
    fs.writeFileSync(path.join(dir,i+'.png'),png,{flag:'wx'});
    return {src,width:png.readUInt32BE(16),height:png.readUInt32BE(20)};
  });
  if(pages.length!==40||images.length!==219||Object.keys(shots).length!==320) throw Error('Incomplete gallery');
  return pages.map(page=>{
    const variants={};
    for (const theme of ['light','dark']) for(const device of ['phone','desktop']){
      variants[theme+'-'+device]=['old','new'].map(side=>{
        const image=images[shots[[side,theme,device,page.id].join('/')]];
        if(!image) throw Error('Missing variant for '+page.id);
        return image;
      });
    }
    return {...page,variants};
  });
}
