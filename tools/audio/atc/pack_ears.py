# Packs the pilot's speech recognition for the site (src/audio/sttWorker.js):
#  - NVIDIA Parakeet TDT-CTC 110M (English, CC BY 4.0; CTC branch, int8 ONNX export from k2-fsa/sherpa-onnx:
#    sherpa-onnx-nemo-parakeet_tdt_ctc_110m-en-36000-int8), base64 in parts (the artifact host takes web file types
#    of at most 20 MiB)
#  - the language model the decoder uses: general English (wordfreq, the 50,000 commonest words; CC BY-SA 4.0 data)
#    mixed with aviation radio (word pairs from every line the site's traffic generator and controller logic can say:
#    corpus from dump_corpus.mjs). General words are never ruled out; aviation only raises the odds.
#  python3 pack_ears.py <model dir> <corpus.txt> <out dir>
import sys, os, re, json, math, base64, collections
from wordfreq import top_n_list, zipf_frequency
src, corpus, out = sys.argv[1:4]
MU, LAM, OOV, NGEN = 0.25, 0.6, -17.0, 50000
words = lambda line: re.findall(r"[a-z']+", line.lower())
ua, ba = collections.Counter(), collections.Counter()
for line in open(corpus):
    if 'undefined' in line: continue
    w = ['<s>'] + words(line); ua.update(w[1:]); ba.update(zip(w, w[1:]))
gen = {w: (zipf_frequency(w, 'en') - 9) * math.log(10) for w in top_n_list('en', NGEN) if re.fullmatch(r"[a-z']+", w)}
tot = sum(ua.values())
vocab = sorted(set(gen) | set(ua))
uni = {w: math.log(MU * ua.get(w, 0) / tot + (1 - MU) * math.exp(gen.get(w, OOV))) for w in vocab}
idx = {w: i for i, w in enumerate(vocab)}
ctx = collections.defaultdict(list); cnt = collections.Counter()
for (v, w), c in ba.items(): ctx[v].append((idx[w], c)); cnt[v] += c
bi = []
for v, lst in ctx.items():
    if v != '<s>' and v not in idx: continue
    bi.append([idx.get(v, -1), cnt[v], len(lst)] + [x for p in sorted(lst) for x in p])
lm = {'mu': MU, 'lam': LAM, 'oov': OOV, 'alpha': 0.6, 'beta': 2.0, 'beam': 12, 'words': vocab, 'uni': [round(uni[w], 2) for w in vocab], 'bi': bi}
os.makedirs(out, exist_ok=True)
json.dump(lm, open(f'{out}/lm.json', 'w'), separators=(',', ':'))
tok = [l.rsplit(' ', 1)[0] for l in open(f'{src}/tokens.txt', encoding='utf-8').read().split('\n') if l]
b64 = base64.b64encode(open(f'{src}/model.int8.onnx', 'rb').read()).decode(); part = 17 * 1024 * 1024
parts = [b64[i:i + part] for i in range(0, len(b64), part)]
for f in os.listdir(out):
    if f.endswith('.txt') or f == 'whisper.json': os.remove(f'{out}/{f}')
for i, p in enumerate(parts): open(f'{out}/ears.{i}.txt', 'w').write(p)
json.dump({'model': 'parakeet_tdt_ctc_110m int8 (CTC)', 'bytes': os.path.getsize(f'{src}/model.int8.onnx'), 'parts': len(parts), 'mels': 80, 'blank': len(tok) - 1, 'tokens': tok}, open(f'{out}/ears.json', 'w'), ensure_ascii=False)
print('vocab', len(vocab), 'bigram contexts', len(bi), 'lm.json', os.path.getsize(f'{out}/lm.json'), 'model parts', len(parts))
