# Builds src/server/whitepaper-words.json from data-src/whitepaper.txt (pdftotext -layout of
# https://bitcoin.org/bitcoin.pdf, sha256 b1674191…f553).
# Each word's points = how many times it (or its plural/singular) appears in the whitepaper.
# Little words (articles, prepositions, conjunctions, pronouns, helper verbs…) don't count.
import collections, json, re, sys

STOP = set("""
a an the and or but nor so yet for if then than though although because while whereas unless until
since as of to in on at by from with without within into onto upon over under above below between
among through throughout during before after about against along across around behind beyond
via per off out up down near toward towards
i me my mine we us our ours you your yours he him his she her hers it its they them their theirs
this that these those who whom whose which what where when why how there here
is am are was were be been being have has had having do does did doing done
can could will would shall should may might must
not no nor only also just very too even still such same other another any each every all both
either neither some more most much many few less least own s t ll ve re d m
let lets it's they'll don't doesn't can't won't isn't
""".split())
JUNK = {"www", "com", "org", "gmx", "satoshin", "http", "https", "pdf", "html", "et", "al", "vol", "pp"}

text = open(sys.argv[1] if len(sys.argv) > 1 else "data-src/whitepaper.txt").read()
text = re.sub(r"-\n\s*", "", text)  # words split across lines
counts = collections.Counter(w.lower() for w in re.findall(r"[A-Za-z]+(?:'[a-z]+)?", text))

def ok(w):
    return len(w) >= 3 and w not in STOP and w not in JUNK and "'" not in w

base = {}
for w in counts:
    b = w
    if w.endswith("ies") and w[:-3] + "y" in counts: b = w[:-3] + "y"
    elif w.endswith("es") and w[:-2] in counts and not w.endswith("ses"): b = w[:-2]
    elif w.endswith("s") and not w.endswith("ss") and w[:-1] in counts: b = w[:-1]
    base[w] = b

groups = collections.defaultdict(lambda: [0, []])
for w, n in counts.items():
    b = base[w]
    if not ok(b): continue
    groups[b][0] += n
    groups[b][1].append(w)

points = {b: n for b, (n, _) in groups.items()}
forms = {w: b for b, (_, ws) in groups.items() for w in ws if w != b}
json.dump({"source": "Bitcoin: A Peer-to-Peer Electronic Cash System (bitcoin.org/bitcoin.pdf)", "points": dict(sorted(points.items(), key=lambda kv: -kv[1])), "forms": forms}, open("src/server/whitepaper-words.json", "w"), indent=0)
top = sorted(points.items(), key=lambda kv: -kv[1])
print(len(points), "words;", sum(1 for v in points.values() if v == 1), "worth 1 point")
print(" | ".join(f"{w} {n}" for w, n in top[:70]))
