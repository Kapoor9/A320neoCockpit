# Packs the radio voice for the site: Piper "en_GB-vctk-medium" (VITS, 109 VCTK speakers; Piper is MIT, VCTK corpus
# CC BY 4.0), from the sherpa-onnx tts-models release (vits-piper-en_GB-vctk-medium.tar.bz2).
# Changes to the model: the speaker is an input vector `g` (512) instead of an id, so two speakers can be blended into
# a new voice; weights are stored as float16 and widened to float32 when the browser builds the session (half the
# download, same sound: max sample difference 0.0004). The host serves web file types only and at most 20 MiB a
# file, so the model is base64 text in parts.  python3 pack_piper.py <model.onnx> <out dir>
import onnx, numpy as np, json, base64, sys, os
from onnx import numpy_helper, helper, TensorProto
src, out = sys.argv[1], sys.argv[2]
m = onnx.load(src); G = m.graph
emb = numpy_helper.to_array([t for t in G.initializer if t.name == 'emb_g.weight'][0]).astype('<f4')
gat = [n for n in G.node if n.op_type == 'Gather' and 'sid' in n.input][0]; G.node.remove(gat)
for n in G.node:
    for i, x in enumerate(n.input):
        if x == gat.output[0]: n.input[i] = 'g'
keep = [i for i in G.input if i.name != 'sid']; del G.input[:]; G.input.extend(keep)
G.input.append(helper.make_tensor_value_info('g', TensorProto.FLOAT, [1, emb.shape[1]]))
inits, casts = [], []
for t in G.initializer:
    if t.name == 'emb_g.weight': continue
    if t.data_type == 1 and np.prod(t.dims) >= 1024:
        inits.append(numpy_helper.from_array(numpy_helper.to_array(t).astype(np.float16), t.name + '__h'))
        casts.append(helper.make_node('Cast', [t.name + '__h'], [t.name], to=TensorProto.FLOAT, name='widen_' + t.name))
    else: inits.append(t)
del G.initializer[:]; G.initializer.extend(inits)
nodes = casts + list(G.node); del G.node[:]; G.node.extend(nodes)
onnx.checker.check_model(m)
data = m.SerializeToString(); b64 = base64.b64encode(data).decode(); part = 17 * 1024 * 1024
parts = [b64[i:i + part] for i in range(0, len(b64), part)]
os.makedirs(out, exist_ok=True)
for i, p in enumerate(parts): open(f'{out}/voice.part{i}.txt', 'w').write(p)
open(f'{out}/speakers.txt', 'w').write(base64.b64encode(emb.tobytes()).decode())
cfg = json.load(open(src + '.json'))
json.dump({'model': 'piper en_GB-vctk-medium', 'bytes': len(data), 'parts': len(parts), 'rate': cfg['audio']['sample_rate'], 'dim': int(emb.shape[1]),
           'ids': cfg['phoneme_id_map'], 'speakers': cfg['speaker_id_map'], 'lang': cfg['espeak']['voice']}, open(f'{out}/voice.json', 'w'))
print('model', len(data), 'bytes in', len(parts), 'parts; speakers', emb.shape)
