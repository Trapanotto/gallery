"""Compress only the three architectural GLBs after build_museum.py.
Painting assets are never read or modified. WebP is decoded by GLTFLoader.
"""
import io,json,struct,pathlib
from PIL import Image
root=pathlib.Path(__file__).resolve().parents[1]
for name in ['foyer','helvetia-gallery','oneiric-gallery','foyer-wc-monument','wc-monument']:
    path=root/'public/models'/f'{name}.glb'
    raw=path.read_bytes()
    length,kind=struct.unpack_from('<II',raw,12)
    doc=json.loads(raw[20:20+length])
    if all(i.get('mimeType')=='image/webp' for i in doc.get('images',[])):
        print(f'{name}: already optimized');continue
    offset=20+length
    size,kind=struct.unpack_from('<II',raw,offset)
    binary=raw[offset+8:offset+8+size]
    replacements={}
    for item in doc.get('images',[]):
        view=doc['bufferViews'][item['bufferView']]
        start=view.get('byteOffset',0)
        im=Image.open(io.BytesIO(binary[start:start+view['byteLength']]))
        im.thumbnail((512,512),Image.Resampling.LANCZOS)
        out=io.BytesIO();im.save(out,format='WEBP',quality=90,method=6)
        replacements[item['bufferView']]=out.getvalue();item['mimeType']='image/webp'
    output=bytearray()
    for i,view in enumerate(doc['bufferViews']):
        while len(output)%4:output.append(0)
        start=view.get('byteOffset',0)
        data=replacements.get(i,binary[start:start+view['byteLength']])
        view['byteOffset']=len(output);view['byteLength']=len(data);output.extend(data)
    for texture in doc.get('textures',[]):
        if 'source' in texture:
            texture.setdefault('extensions',{})['EXT_texture_webp']={'source':texture.pop('source')}
    for key in ['extensionsUsed','extensionsRequired']:
        doc[key]=list(dict.fromkeys(doc.get(key,[])+['EXT_texture_webp']))
    doc['buffers'][0]['byteLength']=len(output)
    while len(output)%4:output.append(0)
    encoded=json.dumps(doc,separators=(',',':')).encode();encoded+=b' '*((-len(encoded))%4)
    result=struct.pack('<III',0x46546c67,2,28+len(encoded)+len(output))+struct.pack('<II',len(encoded),0x4e4f534a)+encoded+struct.pack('<II',len(output),0x004e4942)+output
    path.write_bytes(result)
    print(f'{name}: {len(raw):,} -> {len(result):,} bytes')
