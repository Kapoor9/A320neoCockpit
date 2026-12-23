# The recogniser's language model (src/audio/sttWorker.js): general English (wordfreq, the 50,000 commonest words;
# CC BY-SA 4.0 data) mixed with aviation radio word pairs: what pilots say (pilot_corpus.py) and, optionally, what the
# site's own controllers and traffic say (dump_corpus.mjs). General words are never ruled out; aviation raises the odds.
#  python3 pack_lm.py <out lm.json> <corpus.txt> [more.txt ...]
import sys, re, json, math, collections
from wordfreq import top_n_list, zipf_frequency
MU, LAM, OOV, NGEN = 0.35, 0.8, -17.0, 50000
ua, ba = collections.Counter(), collections.Counter()
for f in sys.argv[2:]:
    for line in open(f):
        w = ['<s>'] + re.findall(r"[a-z']+", line.lower()); ua.update(w[1:]); ba.update(zip(w, w[1:]))
gen = {w: (zipf_frequency(w, 'en') - 9) * math.log(10) for w in top_n_list('en', NGEN) if re.fullmatch(r"[a-z']+", w)}
tot = sum(ua.values()); vocab = sorted(set(gen) | set(ua)); idx = {w: i for i, w in enumerate(vocab)}
uni = {w: math.log(MU * ua.get(w, 0) / tot + (1 - MU) * math.exp(gen.get(w, OOV))) for w in vocab}
ctx = collections.defaultdict(list); cnt = collections.Counter()
for (v, w), c in ba.items():
    if c > 1: ctx[v].append((idx[w], c)); cnt[v] += c
bi = [[idx.get(v, -1), cnt[v], len(l)] + [x for p in sorted(l) for x in p] for v, l in ctx.items()]
json.dump({'mu': MU, 'lam': LAM, 'oov': OOV, 'alpha': 0.6, 'beta': 2.0, 'beam': 12, 'words': vocab, 'uni': [round(uni[w], 2) for w in vocab], 'bi': bi}, open(sys.argv[1], 'w'), separators=(',', ':'))
print('words', len(vocab), 'contexts', len(bi))
