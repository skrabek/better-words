# Data sources and licenses

The extension's code is MIT licensed (see [LICENSE](LICENSE)). The word
index in `data/index/` is built from the open sources below by
`scripts/build-data.mjs`, and the part-of-speech model `data/tagger.json`
is trained by `scripts/build-tagger.mjs`. Because both contain data derived
from CC BY-SA sources, **everything in `data/` is distributed under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)**, with the
attributions and notices below.

`data/meta.json` and `data/tagger-meta.json` record which source files
they were made from (with SHA-256 hashes).

| Source | Used for | License |
| --- | --- | --- |
| [WordNet 3.1](https://wordnet.princeton.edu/) (via the `wordnet-db` npm package) | Synonyms, parts of speech, senses, broader/narrower words, usage labels | WordNet License (below) |
| [Moby Thesaurus II](https://www.gutenberg.org/ebooks/3202) by Grady Ward | Relatedness between words; extra candidates for "Another angle" | Public domain |
| [OpenSubtitles 2018 frequency list](https://github.com/hermitdave/FrequencyWords) by Hermit Dave | Word frequency in speech (for simplicity and formality) | CC BY-SA 4.0 |
| [English Wikipedia word frequency](https://github.com/IlyaSemenov/wikipedia-word-frequency) by Ilya Semenov (2023-04-13 dump) | Word frequency in writing (for simplicity and formality) | Derived from Wikipedia text, CC BY-SA |
| [VADER sentiment lexicon](https://github.com/cjhutto/vaderSentiment) by C.J. Hutto | Emotional intensity (for "Stronger" and "Softer") | MIT |
| [GloVe](https://nlp.stanford.edu/projects/glove/) 6B 300d vectors by Jeffrey Pennington, Richard Socher and Christopher D. Manning (Stanford) | How similarly two words are used, to filter and rank suggestions (build time), and vectors for the 40,000 most common words (`data/context-*`) and for word meanings (in the index), for reading the sentence around a selection | [ODC PDDL](https://opendatacommons.org/licenses/pddl/1-0/) (public domain) |
| [SemCor 3.0](https://web.eecs.umich.edu/~mihalcea/downloads.html#semcor) (Princeton University; WordNet 3.0 mapping by Rada Mihalcea, University of North Texas), via the NLTK data repository | Build time: the average context each word meaning appears in, blended into the meaning vectors in the index (no SemCor text is included) | WordNet License (below) |
| [Universal Dependencies English Web Treebank](https://github.com/UniversalDependencies/UD_English-EWT) 2.16, by Natalia Silveira, Timothy Dozat and the UD contributors, over the LDC English Web Treebank | Training data for the part-of-speech tagger (`data/tagger.json` holds learned weights, not sentences) | CC BY-SA 4.0 |
| `scripts/data/intensity-scales.txt` (this project) | Hand-curated strength scales | MIT, with the code |

Changes made: the sources are combined, filtered (offensive, archaic, rare
and proper-noun entries removed), scored, and reduced to short ranked lists
per word and intent. The tagger model is a set of feature weights learned
from the treebank's tags, plus a list of common words that almost always
take one tag. No source text is included verbatim beyond individual words.

## WordNet License

This license covers WordNet and also SemCor, which Princeton distributes
under the same terms (SemCor: Copyright 1997 by Princeton University; the
WordNet 3.0 mapping is provided "as is" by the University of North Texas).

WordNet Release 3.1

This software and database is being provided to you, the LICENSEE, by
Princeton University under the following license. By obtaining, using
and/or copying this software and database, you agree that you have
read, understood, and will comply with these terms and conditions.:

Permission to use, copy, modify and distribute this software and
database and its documentation for any purpose and without fee or
royalty is hereby granted, provided that you agree to comply with
the following copyright notice and statements, including the disclaimer,
and that the same appear on ALL copies of the software, database and
documentation, including modifications that you make for internal
use or for distribution.

WordNet 3.1 Copyright 2011 by Princeton University. All rights reserved.

THIS SOFTWARE AND DATABASE IS PROVIDED "AS IS" AND PRINCETON
UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
IMPLIED. BY WAY OF EXAMPLE, BUT NOT LIMITATION, PRINCETON
UNIVERSITY MAKES NO REPRESENTATIONS OR WARRANTIES OF MERCHANT-
ABILITY OR FITNESS FOR ANY PARTICULAR PURPOSE OR THAT THE USE
OF THE LICENSED SOFTWARE, DATABASE OR DOCUMENTATION WILL NOT
INFRINGE ANY THIRD PARTY PATENTS, COPYRIGHTS, TRADEMARKS OR
OTHER RIGHTS.

The name of Princeton University or Princeton may not be used in
advertising or publicity pertaining to distribution of the software
and/or database. Title to copyright in this software, database and
any associated documentation shall at all times remain with
Princeton University and LICENSEE agrees to preserve same.

## VADER (MIT License)

Copyright (c) 2016 C.J. Hutto

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
