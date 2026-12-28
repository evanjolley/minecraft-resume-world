/*
 * GENERATED: the chat-relevant lexical subset of declaude_lint.py, from Evan's
 * declauding skill (evanjolley/claude-skills, skills/declauding/scripts/
 * declaude_lint.py). Credit for every pattern below is that skill's. Only the
 * categories that can fire on a one-to-three sentence chat reply are ported;
 * the structural and document-level checks stay in the skill. Regenerate with
 * scripts/eval/port-declaude.mjs rather than editing by hand.
 */
export const DECLAUDE_RULES = [
 [
  "negation-first",
  "\\b(?:is|it's|its|was|it was)\\s+not\\s+(?:that\\s+)?[^.;]{2,60}[.;—-]\\s*(?:it|that)\\s+(?:is|was|'s)\\b",
  "is-not / it-is pair"
 ],
 [
  "negation-first",
  "\\bnot\\s+because\\b[^.]{0,80}—\\s*because\\b",
  "not-because / because"
 ],
 [
  "negation-first",
  "\\b(?:doesn't|does not|didn't|did not)\\s+just\\b[^.]{0,60}\\b(?:it|they)\\b",
  "doesn't just X, it Y's"
 ],
 [
  "negation-first",
  "\\bthe\\s+(?:problem|failure|issue|point|question|bug|risk)\\s+(?:wasn't|isn't|was not|is not)\\b",
  "the problem wasn't X"
 ],
 [
  "negation-first",
  "[.!?]\\s+Not\\s+\\w+[^.]{0,60}\\.",
  "trailing 'Not X.' fragment"
 ],
 [
  "negation-first",
  ",\\s*not\\s+[a-z][^.]{0,40}\\.\\s*$",
  "X, not Y closer"
 ],
 [
  "negation-first",
  "\\b(?:is|are|was|were)\\s+[a-z]{3,20},\\s*not\\s+[a-z]{3,20}\\.",
  "X is A, not B — mid-paragraph, check the reader was holding B"
 ],
 [
  "significance",
  "\\bthe\\s+(?:real|actual|true|useful|interesting|important|key)\\s+(?:question|problem|issue|point|reason|answer|finding|story|move|tool|test|variable|number|fix|heuristic|lesson|insight|takeaway|culprit|cause|trap|trick|win)\\b",
  "the real/actual X"
 ],
 [
  "significance",
  "\\bthe\\s+(?:part|thing|bit|piece|detail)\\s+(?:that|which)\\b",
  "the part that — designation; the reader decides what matters"
 ],
 [
  "significance",
  "\\bthe\\s+(?:one|leg|row|line|number|question)\\s+that\\s+(?:matters|counts|transfers|makes the point|does the work|answers|explains)\\b",
  "the X that matters"
 ],
 [
  "significance",
  "\\b(?:here'?s|this is)\\s+(?:the thing|where it gets interesting|what)\\b",
  "here's the thing"
 ],
 [
  "significance",
  "\\bhere(?:'?s|\\s+is)\\s+(?:the|a|my|one)\\s+(?:twist|catch|kicker|rub|surprising|interesting|best|worst)\\b",
  "staged reveal — 'here's the twist/catch/kicker'"
 ],
 [
  "significance",
  "\\b(?:that|this|it)(?:'?s|\\s+(?:is|was))\\s+the\\s+part\\b",
  "that's the part — the reader decides which part"
 ],
 [
  "significance",
  "\\bmy\\s+favou?rite\\s+part\\s+of\\b",
  "gesturing at a favoured detail instead of stating it"
 ],
 [
  "significance",
  "\\band\\s+(?:that'?s|it has)\\s+(?:the interesting part|a name here)\\b",
  "manufactured reveal"
 ],
 [
  "significance",
  "\\bthe\\s+(?:one|only)\\s+thing\\s+(?:nobody|no one)\\b",
  "the one thing nobody"
 ],
 [
  "significance",
  "\\b(?:most|more)\\s+(?:interesting|telling|revealing|surprising)\\s+(?:part|thing|number|finding)\\b",
  "significance tag"
 ],
 [
  "significance",
  "\\bNobody\\s+(?:had\\s+)?(?:checked|noticed|asked|mentioned|said|told|saw|knew|looked|realized|realised|caught|tried|bothered|thought)\\b",
  "unfalsifiable 'nobody' claim — earned only with a named mechanism"
 ],
 [
  "agency",
  "\\b(?:the\\s+)?(?:table|chart|graph|data|numbers?|median|mean|metric|figure|plot|log|code|result|headline)\\s+(?:shows?|hides?|tells?|reveals?|says?|proves?|admits?|knows?|wants?)\\b",
  "inanimate subject acting"
 ],
 [
  "agency",
  "\\b(?:is|are|was|were)\\s+doing\\s+the\\s+work\\b",
  "X is doing the work"
 ],
 [
  "agency",
  "(?<!\\bI )(?<!\\byou )(?<!\\bwe )(?<!\\bthey )\\b(?:earns?|demands?|buys?|deserves?)\\s+(?:its|their|the)\\s+\\w+",
  "abstraction earning something"
 ],
 [
  "agency",
  "\\b(?:truncation|quantization|rescoring|compression|optimization|abstraction|complexity|scalability)\\s+(?:cuts?|adds?|breaks?|solves?|reranks?|is a concern)\\b",
  "nominalization as agent"
 ],
 [
  "agency",
  "\\b(?:about to|going to)\\s+discover\\b",
  "tool personified"
 ],
 [
  "agency",
  "\\b(?:it|this|that|which|the\\s+[a-z_]+)(?:\\s+[a-z_]+)?\\s+(?:bites|promises|forgets|misunderstands|pretends|hopes|swallows)\\b",
  "animate verb on an inanimate subject — say what happens (entry 4)"
 ],
 [
  "deferred-noun",
  "\\bOne\\s+thing\\s+(?:is|isn't|is not|that)\\b",
  "One thing ..."
 ],
 [
  "deferred-noun",
  "\\bThe\\s+(?:second|third|fourth|fifth|sixth|seventh|other|last)\\s+(?:is|isn't|is not|does|doesn't)\\b\\s*[.,]",
  "pointer instead of name"
 ],
 [
  "deferred-noun",
  "\\bThere\\s+(?:was|is)\\s+(?:just\\s+)?one\\s+(?:problem|catch|issue|wrinkle)\\b",
  "there was just one problem"
 ],
 [
  "announce",
  "^(?:One|Two|Three|Four|A single|The one)\\s+[a-z][\\w -]{2,30},\\s+(?:not|un\\w+|left|stated|worth|flagged|still|so far)\\b[^.:;]{0,25}[:.]",
  "counted label announcing the content it precedes"
 ],
 [
  "announce",
  "\\b(?:One|Two|Three|Four)\\s+things?\\s+(?:I|we)\\s+(?:did|didn'?t|have|haven'?t|will|won'?t)\\b[^.:;]{0,20}[:.]",
  "announcing a list of what you did before doing it"
 ],
 [
  "announce",
  "\\band\\s+worth\\s+(?:saying|noting|restating|repeating|mentioning|a\\s+look)\\b[^.]{0,25}:",
  "'and worth saying why' — say why"
 ],
 [
  "announce",
  "^(?:One|Two|Three|Four)\\s+[a-z][\\w -]{2,25}\\s+(?:left\\s+(?:alone|aside|open|unfixed)|unresolved|unfixed|untouched|not\\s+fixed)\\s*[.:]",
  "counted label with a participle qualifier, no comma"
 ],
 [
  "announce",
  "^The\\s+\\w+,\\s+(?:worth|stated|noted|flagged|measured|left)\\s+\\w+[^.:;]{0,45}:",
  "appositive caption before the content"
 ],
 [
  "locator",
  "\\bthe\\s+(?:seam|hinge|joint|fault[- ]line|crux|linchpin|leg|place)\\s+where\\b",
  "structural-metaphor locator"
 ],
 [
  "locator",
  "\\bload[- ]bearing\\b",
  "load-bearing as metaphor"
 ],
 [
  "staging",
  "\\b(?:but\\s+)?here'?s\\s+where\\s+it\\s+gets\\b",
  "here's where it gets"
 ],
 [
  "staging",
  "\\bwhat\\s+(?:I|we|you)\\s+(?:didn't|did not)\\s+(?:realize|know|expect)\\b",
  "movie-trailer voiceover"
 ],
 [
  "staging",
  "\\bthis\\s+is\\s+the\\s+story\\s+of\\b",
  "trailer opener"
 ],
 [
  "staging",
  "\\band\\s+that'?s\\s+(?:when|where|why)\\b",
  "and that's when"
 ],
 [
  "staging",
  "^\\s*(?:So|Then|And)\\s+(?:the|here|now)\\b[^.\\n]{0,40}:\\s*$",
  "colon-staged section lead"
 ],
 [
  "staging",
  "\\bthe\\s+(?:defensible|honest|short|real)\\s+(?:statement|answer|version)\\s*:",
  "noun-phrase colon stage"
 ],
 [
  "em-dash",
  "—\\s*[^—\\n]{3,90}[.!?]\\s*$",
  "clause after a dash running to the end of the sentence — dash as drum roll"
 ],
 [
  "triad",
  "\\b(?!who\\b|which\\b|that\\b|when\\b)(\\w+(?:\\s+\\w+){0,2}),\\s+(?!who\\b|which\\b|that\\b|when\\b|obviously\\b|however\\b)(\\w+(?:\\s+\\w+){0,2}),\\s+and\\s+(?!who\\b|which\\b|that\\b|when\\b)(\\w+(?:\\s+\\w+){0,2})\\b",
  "three parallel items — check the content has three, not two padded or five truncated"
 ],
 [
  "rhetorical-q",
  "^\\s*(?:So\\s+)?(?:how|why|what|where|when|does|is|can|should)\\b[^?\\n]{0,70}\\?\\s*$",
  "standalone rhetorical question — check if you answer your own question next"
 ],
 [
  "self-grading",
  "\\b(?:earned,?\\s+not\\s+asserted|not\\s+a\\s+relabel|to be clear,\\s*this is)\\b",
  "grading own rigor"
 ],
 [
  "self-grading",
  "\\b(?:that|this)\\s+is\\s+what\\s+the\\s+(?:data|numbers?|table|evidence)\\s+shows?\\b",
  "that is what the data shows"
 ],
 [
  "self-grading",
  "\\b(?:it'?s|it is)\\s+(?:worth|important)\\s+(?:noting|mentioning|pointing out)\\b",
  "worth noting"
 ],
 [
  "self-grading",
  "\\ba\\s+distinction\\s+worth\\b",
  "grading the distinction"
 ],
 [
  "self-grading",
  "\\bgenuinely\\s+(?:useful|interesting|hard|novel|different|new|considered|rigorous|surprising|original|important)\\b",
  "intensifier as self-grade"
 ],
 [
  "humility",
  "\\b(?:better|sharper|cleaner)\\s+than\\s+mine\\b",
  "ranking others above yourself"
 ],
 [
  "humility",
  "\\b(?:this\\s+might\\s+be\\s+a\\s+small\\s+thing|probably\\s+nobody\\s+cares|not\\s+sure\\s+this\\s+is\\s+worth)\\b",
  "apologizing for the piece"
 ],
 [
  "humility",
  "\\bclassic\\s+me\\b",
  "self-deprecation as performance"
 ],
 [
  "throat-clearing",
  "\\b(?:in this (?:post|article|piece),?\\s*(?:I|we)'?ll|I want to talk about|let me explain|first,? some background|before I get into)\\b",
  "preamble"
 ],
 [
  "throat-clearing",
  "\\b(?:let me|I'?ll)\\s+(?:consult|check|search|pull up|recall)\\s+my\\b",
  "AI self-narration"
 ],
 [
  "throat-clearing",
  "(?:^|[.!?]\\s+)At\\s+its\\s+(?:core|heart),",
  "at its core — the sentence after the comma is the claim"
 ],
 [
  "rtfm",
  "\\b(?:it turns out|I finally (?:discovered|realized|found)|hidden in the|buried in the (?:docs|api))\\b",
  "RTFM as revelation"
 ],
 [
  "rtfm",
  "(?:^|[.!?\\u2013\\u2014]\\s+)Turns\\s+out\\b",
  "bare 'Turns out' opener — a casual reveal bolted to a tidy conclusion"
 ],
 [
  "dev-cliche",
  "\\b(?:footgun|shot itself in the foot|rabbit hole|yak[- ]shav\\w*|belt[- ]and[- ]suspenders|moving the needle|first[- ]class citizen|under the hood|just works|sane defaults|almost killed it|batteries[- ]included|zero[- ]config(?:uration)?)\\b",
  "generic developer vocabulary"
 ],
 [
  "dev-cliche",
  "\\b(?:hold|holds|held|fit|fits)\\s+(?:it\\s+)?in\\s+your\\s+head\\b",
  "dev-blog boilerplate for simplicity — say how big it is"
 ],
 [
  "slop",
  "\\b(?:delve|tapestry|testament to|navigate the complexities|in today'?s fast[- ]paced|realm of|robust|seamless|leverage|utilize|crucial|pivotal|myriad|plethora|elevate|unlock the|harness the|embark|dive deep|at the end of the day|meticulous(?:ly)?|multifaceted|bustling|commendable|ever-evolving|interplay|garner(?:s|ed|ing)?)\\b",
  "slop vocabulary"
 ],
 [
  "editorializing",
  "\\b(?:collapse[sd]?|catastrophic|dramatic(?:ally)?|brutal|staggering|remarkable|impressive)\\b",
  "check the number justifies the adjective"
 ],
 [
  "editorializing",
  "\\b(?:finally|belatedly|ultimately|eventually|inevitably),\\s+(?:finally|belatedly|ultimately|eventually|inevitably),?\\s",
  "doubled adverb — one of them is the verdict"
 ],
 [
  "time-inflation",
  "\\b(?:a (?:month|few months|while) ago|for a long time|all year|recently|these days)\\b",
  "ground the duration or drop it"
 ],
 [
  "aphorism",
  "\\bthe\\s+kind\\s+of\\s+\\w+\\s+that\\b[^.]{0,60}\\band\\s+is\\s+not\\b",
  "X that looks like Y and is not"
 ],
 [
  "aphorism",
  "\\bthe\\s+\\w+\\s+that\\s+looks\\s+like\\s+\\w+",
  "X that looks like Y"
 ],
 [
  "aphorism",
  "\\b(?:by\\s+a\\s+wide\\s+margin|was\\s+the\\s+move)\\b",
  "quotable closer"
 ],
 [
  "aphorism",
  "\\bthe\\s+(?:entire|whole)\\s+\\w+\\s+of\\s+the\\s+thing\\b",
  "quotable closer"
 ],
 [
  "staging",
  "\\b(?:here|this)\\s+is\\s+what\\s+[^.]{0,60}\\blooks?\\s+like\\b",
  "here is what X looks like"
 ],
 [
  "staging",
  "\\bthen\\s+the\\s+(?:useful|real|interesting)\\s+question\\b",
  "heralding your own question"
 ],
 [
  "staging",
  "\\b(?:Here|This)\\s+is\\s+what\\s+[^.\\n]{0,60}:",
  "announces a list before giving it"
 ],
 [
  "staging",
  "\\bwhich\\s+(?:was|is)\\s+this\\s*:",
  "withheld payload — the colon buys a beat"
 ],
 [
  "staging",
  "\\bthat'?s\\s+not\\s+quite\\s+right\\b",
  "self-correcting opener — the correction is the sentence; the error was supplied"
 ],
 [
  "copula",
  "\\b(?:serves?|stands?|acts?)\\s+as\\s+(?:a|an|the)\\b",
  "serves as — use is"
 ],
 [
  "copula",
  "\\bboasts?\\s+(?:a|an|the|over|more than|some|\\d)",
  "boasts — use has"
 ],
 [
  "copula",
  "\\b(?:it|which|that|the\\s+\\w+)\\s+features\\s+(?:a|an|the|over|\\d)",
  "features — use has"
 ],
 [
  "copula",
  "\\b(?:represents?|represented|marks?|marked)\\s*(?:,\\s*[^,\\n]{0,45},)?\\s*(?:a|an|the)\\s+(?:kind|sort|type)\\s+of\\b",
  "represents a kind of X — use is"
 ],
 [
  "copula",
  "\\b(?:represents|represented|marks|marked)\\s*(?:,\\s*[^,\\n]{0,45},)?\\s*(?:a|an|the)\\s+(?:shift|turning point|milestone|step|departure|moment|horizon|threshold)\\b",
  "represents a shift"
 ],
 [
  "participle",
  ",\\s*(?:highlight|underscor|emphasiz|reflect|symboliz|showcas|ensur|foster|cultivat|encompass|solidif|cement|underlin)\\w*ing\\b",
  "participle tail asserting significance"
 ],
 [
  "participle",
  ",\\s*contributing\\s+to\\b",
  "participle tail asserting significance"
 ],
 [
  "participle",
  ",\\s+\\w{3,}ing\\b[^.!?\\n]{0,70}[.!?]",
  "participle tail at sentence end — cut it, or make the claim its own sentence"
 ],
 [
  "false-range",
  "\\bfrom\\s+[^,.;]{3,45}\\s+to\\s+[^,.;]{3,45},\\s*from\\s+",
  "stacked from-X-to-Y ranges"
 ],
 [
  "false-range",
  "\\b(?:everything|anything|ranging)\\s+from\\b[^.]{0,60}\\bto\\b",
  "false range — list the items"
 ],
 [
  "false-range",
  "^From\\s+the\\s+[^,.;\\n]{3,45}\\s+to\\s+the\\s+[^,.;\\n]{3,45},",
  "sentence-initial from-X-to-Y — check X and Y are endpoints of something"
 ],
 [
  "list-shape",
  "^\\s*[-*+]\\s+\\*\\*[^*\\n]{2,45}\\*\\*\\s*:",
  "inline-header bullet — the label restates the item"
 ],
 [
  "list-shape",
  "^\\s*[-*+]\\s+\\*\\*[^*\\n]{2,45}:\\*\\*",
  "inline-header bullet — the label restates the item"
 ],
 [
  "list-shape",
  "^\\s*[-*+]\\s+\\*\\*(\\w{4,})[^*\\n]{0,44}\\*\\*\\s*:?\\s+(?:the|a|an)?\\s*\\1\\b",
  "the bold label restates the item — an outline showing through the prose"
 ],
 [
  "chatbot",
  "\\b(?:great|excellent|good)\\s+question\\b",
  "chatbot residue"
 ],
 [
  "chatbot",
  "\\byou'?re\\s+absolutely\\s+right\\b",
  "chatbot residue"
 ],
 [
  "chatbot",
  "\\bI\\s+hope\\s+this\\s+helps\\b",
  "chatbot residue"
 ],
 [
  "chatbot",
  "\\blet\\s+me\\s+know\\s+if\\s+you'?d\\b",
  "chatbot residue"
 ],
 [
  "chatbot",
  "\\b(?:would|do)\\s+you\\s+(?:like|want)\\s+me\\s+to\\b",
  "chatbot residue"
 ],
 [
  "chatbot",
  "\\bwant\\s+me\\s+to\\s+(?:give|show|expand|continue|explain)\\b",
  "chatbot residue"
 ],
 [
  "chatbot",
  "\\b(?:should|shall)\\s+I\\s+continue\\b",
  "chatbot residue"
 ],
 [
  "chatbot",
  "^\\s*(?:Certainly|Of course|Absolutely)[!,]",
  "chatbot residue"
 ],
 [
  "chatbot",
  "\\bhere\\s+is\\s+an\\s+overview\\s+of\\b",
  "chatbot residue"
 ],
 [
  "filler",
  "\\bin\\s+order\\s+to\\b",
  "in order to — use to"
 ],
 [
  "filler",
  "\\bdue\\s+to\\s+the\\s+fact\\s+that\\b",
  "due to the fact that — use because"
 ],
 [
  "filler",
  "\\bat\\s+this\\s+point\\s+in\\s+time\\b",
  "at this point in time — use now"
 ],
 [
  "filler",
  "\\bin\\s+the\\s+event\\s+that\\b",
  "in the event that — use if"
 ],
 [
  "filler",
  "\\bhas\\s+the\\s+ability\\s+to\\b",
  "has the ability to — use can"
 ],
 [
  "filler",
  "\\bit\\s+is\\s+important\\s+to\\s+note\\s+that\\b",
  "delete the frame, keep the claim"
 ],
 [
  "filler",
  "\\b(?:could|might|may|can)\\s+(?:potentially|possibly|arguably|conceivably)\\b",
  "stacked hedges — one carries the uncertainty"
 ],
 [
  "filler",
  "\\bpotentially\\s+possibly\\b",
  "stacked hedges"
 ],
 [
  "filler",
  "\\bin\\s+its\\s+own\\s+way,?\\s+a\\s+kind\\s+of\\b",
  "double hedge on a plain noun"
 ],
 [
  "gap-fill",
  "\\bmaintains?\\s+a\\s+low\\s+profile\\b",
  "stock filler for an absent source"
 ],
 [
  "gap-fill",
  "\\bkeeps?\\s+(?:personal\\s+)?details?\\s+private\\b",
  "stock filler for an absent source"
 ],
 [
  "gap-fill",
  "\\b(?:is|are)\\s+not\\s+publicly\\s+available\\b",
  "say what is not known, or cut"
 ],
 [
  "gap-fill",
  "\\bbased\\s+on\\s+(?:the\\s+)?available\\s+information\\b",
  "meta-sentence about the search, not the subject"
 ],
 [
  "gap-fill",
  "\\bas\\s+of\\s+my\\s+last\\s+(?:update|training)\\b",
  "knowledge-cutoff disclaimer"
 ],
 [
  "gap-fill",
  "\\bdetails\\s+(?:about|are)[^.]{0,50}\\b(?:limited|scarce|not\\s+extensively)\\b",
  "meta-sentence about the search"
 ],
 [
  "gap-fill",
  "\\bit\\s+is\\s+believed\\s+that\\b",
  "unsourced guess"
 ],
 [
  "gap-fill",
  "\\blikely\\s+(?:grew\\s+up|studied|began|started|attended)\\b",
  "unsourced guess about a person"
 ],
 [
  "gap-fill",
  "\\b(?:experts\\s+(?:say|agree|believe|warn)|research\\s+(?:shows|suggests|has\\s+shown)|studies\\s+(?:show|suggest|have\\s+shown)|industry\\s+best\\s+practices?)\\b",
  "vague authority — name the source or drop the attribution (see Do not invent specifics)"
 ],
 [
  "diff-anchored",
  "\\b(?:was|were)\\s+added\\s+to\\s+(?:replace|fix|handle|support)\\b",
  "documents the change, not the thing"
 ],
 [
  "diff-anchored",
  "\\bthe\\s+(?:previous|old|former)\\s+(?:approach|implementation|version|behaviour|behavior|method)\\b",
  "documents the change, not the thing"
 ],
 [
  "diff-anchored",
  "\\bhas\\s+(?:since\\s+)?been\\s+(?:updated|changed|replaced|refactored)\\s+to\\b",
  "documents the change, not the thing"
 ],
 [
  "diff-anchored",
  "\\bwe\\s+now\\s+(?:use|do|call|store|write)\\b",
  "documents the change, not the thing"
 ],
 [
  "subjectless",
  "\\bNo\\s+\\w+(?:\\s+\\w+){0,2}\\s+(?:needed|required)\\s*[.!]",
  "subjectless claim — name the actor"
 ],
 [
  "subjectless",
  "\\b(?:is|are)\\s+\\w+ed\\s+automatically\\b",
  "subjectless claim — who does it?"
 ],
 [
  "aphorism",
  ",\\s*so\\s+(?:a|an|the|it|they|you)\\s+[^.]{0,50}\\bnever\\b[^.]{0,40}\\.",
  "welded epigram — second clause restates the first as a maxim"
 ],
 [
  "aphorism",
  ",\\s*and\\s+(?:the|its)\\s+(?:failure|error|cost|risk|difference|effect|result|damage|loss)\\s+[^.]{0,40}\\bis\\b[^.]{0,30}\\.",
  "welded epigram — second clause generalizes the first"
 ],
 [
  "aphorism",
  ",\\s*(?:so|and)\\s+nothing\\s+\\w+s\\b[^.]{0,40}\\.",
  "welded epigram — 'and nothing X's' closer"
 ],
 [
  "spec-ese",
  "(?:^|[.!?]\\s+)That\\s+(?:child|session|process|container|job|worker|request|instance|delegate)\\b(?!'s)",
  "demonstrative subject for a thing already named — use 'it'"
 ],
 [
  "spec-ese",
  "\\bdoes\\s+not\\s+itself\\b",
  "reflexive-emphatic formality"
 ],
 [
  "spec-ese",
  "\\b(?:idles?|sits?|waits?)\\s+awaiting\\b",
  "latinate state verb plus participle tail"
 ],
 [
  "spec-ese",
  "\\bawaiting\\s+(?:input|instructions|a\\s+\\w+|the\\s+\\w+)\\b",
  "awaiting — say what the reader has to do"
 ],
 [
  "spec-ese",
  "\\b(?:holds|carries|comprises|obtains)\\s+no\\s+\\w+",
  "latinate state verb — say what is not there"
 ],
 [
  "spec-ese",
  "\\bnever\\s+carries\\s+a\\b",
  "latinate state verb for a permission or flag"
 ],
 [
  "announce",
  "^[^.\\n]{10,90},\\s*plus\\s+the\\s+\\w+",
  "'X, plus Y' standfirst — a contents list shaped as a sentence"
 ],
 [
  "announce",
  ",\\s*(?:plus|and)\\s+the\\s+\\w+\\s+(?:the|that|which)\\s+\\w+\\s+(?:leaves?|skips?|misses?|omits?)\\b",
  "coy reduced relative — name what is in it"
 ],
 [
  "hyphenation",
  "\\b(?:is|are|was|were|feels?|seems?)\\s+(?:high-quality|cross-functional|data-driven|end-to-end|real-time|long-term|well-known|client-facing|decision-making|third-party|open-source)\\b",
  "drop the hyphen after the noun"
 ],
 [
  "flat-certainty",
  "\\b(?:plainly|quietly|outright|merely|provably|demonstrably|empirically|vacuously|adversarially|legitimately|structurally)\\s+(?=\\w)",
  "flat-certainty adverb — say what makes it true, or cut it"
 ],
 [
  "flat-certainty",
  "\\b(?:is|are|was|were|reads?|remains?|stays?)\\s+(?:plainly|quietly|merely|genuinely|outright)\\b",
  "adverb asserting the reader's reaction"
 ],
 [
  "flat-certainty",
  "\\b(?:deliberately|genuinely|honestly|routinely|silently|identically|precisely)\\s+\\w+(?:ed|ing|s)\\b",
  "flat-certainty adverb on a verb — check it names a contrast the reader can check"
 ],
 [
  "juridical",
  "\\b(?:the\\s+)?\\w+\\s+(?:refuses|declines|admits|rules|ratifies|sanctions|honou?rs|forbids|governs|decides|settles)\\s+(?:the|a|an|any|no|that|it)\\b",
  "juridical verb — name the mechanism and its exit condition"
 ],
 [
  "juridical",
  "\\b(?:a|the|its|this|that|one)\\s+(?:refusal|ruling|verdict|precedent|carve-out|remedy|obligation|standing|grounds)\\b",
  "juridical noun for a program state"
 ],
 [
  "juridical",
  "\\b(?:has|have|had|lacks?|without|no)\\s+standing\\b",
  "standing — say what the caller is missing"
 ],
 [
  "verification",
  "\\b(?:byte|bit)-(?:identical|exact|identity|for-byte)\\b",
  "verification compound — put the diff or the number beside it"
 ],
 [
  "verification",
  "\\bbyte-for-byte\\b",
  "verification compound — put the diff beside it"
 ],
 [
  "verification",
  "\\bmutation-(?:checked|verified|tested|proof)\\b",
  "mutation compound — say what the run killed and what survived"
 ],
 [
  "verification",
  "\\b(?:live|hand|cross|independently|adversarially)-(?:verified|checked|tested|confirmed|audited)\\b",
  "verification compound — state what was run and what came back"
 ],
 [
  "verification",
  "\\bre-(?:derived?|derives|deriving|verified|verifies|measured|measures|checked|confirmed|read|reads)\\b",
  "re- prefix claims a second pass — say what the second pass did differently"
 ],
 [
  "verification",
  "\\broot-caused\\b",
  "root-caused — name the cause"
 ],
 [
  "privative",
  "\\b(?:is|are|was|were|remains?|stays?|left|leaves?)\\s+(?:ungated|unguarded|unwired|uncapped|unbuilt|unparseable|unverifiable|unmeasured|unresolvable|vacuous|inert)\\b",
  "privative coinage — say what is missing, and where"
 ],
 [
  "privative",
  "\\b(?:an?|the|three|two|several|most|all)\\s+(?:ungated|unguarded|unwired|uncapped|unbuilt|unmeasured|unverifiable)\\s+\\w+",
  "privative coinage naming a thing by what was not done to it"
 ],
 [
  "exhaustive",
  "\\bnothing\\s+(?:in|else|about|here|there)\\b[^.]{0,60}\\b(?:does|is|can|could|would|varies|reaches|touches|explains)\\b",
  "exhaustive negation — state the scope you checked"
 ],
 [
  "exhaustive",
  "\\bnowhere\\s+(?:else|in|for|to)\\b",
  "nowhere — a universal over an unnamed search"
 ],
 [
  "exhaustive",
  "\\b(?:no|not\\s+a\\s+single)\\s+(?:path|caller|branch|test|case|line|file)\\s+\\w+s\\b",
  "universal negative — bound it to a set the reader can see"
 ],
 [
  "exhaustive",
  "\\bcan\\s+never\\b|\\bwill\\s+never\\b|\\bnever\\s+(?:fires|happens|reaches|runs|returns)\\b",
  "never — an absolute is the most expensive claim and the cheapest to assert"
 ],
 [
  "candour",
  "\\bI\\s+(?:will\\s+not|won'?t)\\s+pretend\\b",
  "announced sincerity — show it instead"
 ],
 [
  "candour",
  "\\b(?:I'?ll|let'?s|to)\\s+be\\s+(?:honest|clear|blunt|real)\\b",
  "announced sincerity — the sentence after this is the one you meant to write"
 ],
 [
  "candour",
  "(?:^|[.!?\\u2013\\u2014]\\s+)(?:honestly|look|truthfully|frankly)\\s*,",
  "confiding opener — delete it and keep the sentence"
 ],
 [
  "candour",
  "\\b(?:you\\s+)?(?:do\\s+not|don'?t)\\s+(?:have\\s+to\\s+)?take\\s+my\\s+word\\s+for\\b",
  "invitation to verify with nothing to verify against — link the thing"
 ],
 [
  "reversal",
  "[;:,]\\s+[^.;:!?\\n]{2,50}\\s(?:did|does|do|was|were|is|are|has|have|had|can|could|would|will)(?:n'?t|\\s+not)\\s*[.;]",
  "clause landing on a bare auxiliary — say what the second half claims"
 ],
 [
  "reversal",
  "[.!?]\\s+[A-Z][^.;:!?\\n]{2,40}\\s(?:did|does|was|were|is|are|has|have|had|can|could|would|will)(?:n'?t|\\s+not)\\s*\\.",
  "sentence landing on a bare auxiliary — the verb is elided and the beat is doing the work"
 ],
 [
  "reversal",
  "\\b(?:maybe|perhaps)\\s+\\w+[^.!?\\n]{0,40}\\s(?:would|could|might|should|did|had|was|is)(?:n'?t)\\s+(?:have\\s*)?\\.",
  "speculative reversal on a stranded auxiliary"
 ],
 [
  "retroactive",
  "\\b(?:that|this|which)(?:'?s|\\s+(?:is|was))\\s+why\\b[^.!?\\n]{0,80}?\\b(?:matter(?:s|ed)|count(?:s|ed))\\b",
  "grading a passage the reader has already read"
 ],
 [
  "totalizing",
  "(?<!here)(?:\\b(?:is|was|are|were)|'?s)\\s+the\\s+(?:whole|entire)\\s+(?:point|game|thing|trick|pitch|idea|story|premise|argument|bug|business\\s+model)\\b",
  "the whole point — claims a total where a part was shown"
 ],
 [
  "totalizing",
  "\\bthe\\s+(?:whole|entire)\\s+(?:point|game|trick|pitch|premise|argument|business\\s+model)\\s+(?:is|was)\\b",
  "the whole point is — the flipped twin"
 ],
 [
  "totalizing",
  "\\bhere(?:'?s|\\s+is)\\s+the\\s+(?:whole|entire)\\s+\\w+",
  "here's the whole X — a total announced, not shown"
 ],
 [
  "totalizing",
  "\\bthe\\s+only\\s+[\\w'-]+(?:\\s+[\\w'-]+){0,2}?\\s+(?:I|you|we|they)\\s+(?:trust|need|needs|want|wants|use|uses|care|believe)\\b",
  "narrowing superlative over an unnamed set"
 ],
 [
  "totalizing",
  "\\bthe\\s+only\\s+[\\w'-]+\\s+that\\s+(?:matters|counts|works|survives)\\b",
  "narrowing superlative — name the set or drop the only"
 ],
 [
  "obituary",
  "\\blong\\s+live\\s+\\w+",
  "obituary headline — name what changed"
 ],
 [
  "significance",
  "\\bthe\\s+punchline(?:\\s+(?:is|was|being)\\b|\\s*[:?])",
  "the punchline is — staged reveal; state it (entry 1)"
 ],
 [
  "self-grading",
  "(?:\\b(?:is|are|was|were|feels?|felt|seems?|seemed)|'s)\\s+(?:\\w+\\s+){0,2}?worth\\s+naming\\b(?!\\s+names\\b)|\\bworth\\s+naming\\s*:",
  "worth naming — name it (entry 13)"
 ],
 [
  "candour",
  "\\bsit(?:s|ting)?\\s+with\\s+(?:that|this|it|(?:the|your)\\s+(?:discomfort|feelings?|tension|weight|uncertainty|ambiguity|grief|silence|unease))\\b",
  "instruction to sit with a feeling — say what the reader should take from it (entry 48)"
 ],
 [
  "candour",
  "(?<!\\bif )\\byou\\s+already\\s+knows?\\s+(?:the\\s+answer|what|how|why|this|that|it)\\b",
  "presumed shared knowledge — say the thing you assume they know (entry 48)"
 ],
 [
  "triad",
  "\\bno[-\\s][^,.;:!?\\n—]{1,30}?(?:\\s*,\\s*(?:and\\s+|or\\s+)?|\\s+(?:and|or)\\s+)no[-\\s][^,.;:!?\\n—]{1,30}?(?:\\s*,\\s*(?:and\\s+|or\\s+)?|\\s+(?:and|or)\\s+)no[-\\s]\\w+",
  "negation chain — 'no X, no Y, no Z' is a triad built from absences; list what it does have (entry 26)"
 ],
 [
  "promo",
  "\\b(?:game[- ]chang\\w*|cutting[- ]edge|best[- ]in[- ]class|battle[- ]tested|enterprise[- ](?:grade|ready)|production[- ]ready|future[- ]proof\\w*|revolutionary|world[- ]class|next[- ]generation)\\b",
  "promotional adjective — state the behaviour that would justify it (entry 59)"
 ],
 [
  "promo",
  "\\bgive\\s+(?:it|this|the|us)\\s+(?:repo\\s+|project\\s+)?a\\s+star\\b|\\bstar\\s+(?:and|&)\\s+watch\\b|\\bstar\\s+(?:this|the)\\s+(?:repo|project)\\b|\\bfollow\\s+us\\b|\\bjoin\\s+(?:our|the)\\s+(?:community|discord|slack)\\b",
  "call to promote the project — cut unless promotion is the document's job (entry 59)"
 ],
 [
  "promo",
  "(?:^|[.!?]\\s+)(?:fed\\s+up\\s+with|tired\\s+of|ready\\s+to|looking\\s+for)\\b[^?\\n]{0,80}\\?",
  "sales question — state the difference or the next step (entry 59)"
 ],
 [
  "promo",
  "\\bdespite\\s+(?:these|those|such|its|their|the|numerous|significant|ongoing)\\s+(?:\\w+\\s+)?challenges\\b|\\b(?:faces?|faced|facing)\\s+(?:several|numerous|significant|various|a\\s+number\\s+of)\\s+challenges\\b|\\bchallenges\\s+remain\\b|\\bremains\\s+to\\s+be\\s+seen\\b|\\b(?:only\\s+)?time\\s+will\\s+tell\\b",
  "stock challenges-and-outlook ending — say what is unresolved and what would settle it (entry 59)"
 ],
 [
  "chatbot",
  "\\b(?:contentReference|oaicite|attributableIndex)\\b|\\bturn\\d+(?:search|news|image|view)\\d+\\b|[?&]utm_source=",
  "citation marker or tracking parameter pasted from a chat answer — strip it, keep the link (entry 31)"
 ],
 [
  "significance",
  ",\\s+and\\s+(?:here'?s|here\\s+is)\\s+why\\b|,\\s+and\\s+(?:the\\s+reason|that|this)\\s+matters\\b",
  "evaluative tail — asks the reader to care before the claim arrives; state the reason (entry 3)"
 ],
 [
  "significance",
  "\\b(?:that|it|this)(?:'s|\\s+is)\\s+not\\s+nothing\\b",
  "litotes as a significance tag — say how much it is (entry 3)"
 ],
 [
  "negation-first",
  "(?:^|[.!?]\\s+)(?:Don'?t|Do\\s+not)\\s+call\\s+(?:it|this|that)\\b[^.]{0,60}\\.\\s+Call\\s+it\\b",
  "don't call it X, call it Y — name it once (entry 2)"
 ],
 [
  "staging",
  "\\b(?:smoking\\s+gun|moment\\s+of\\s+truth|tell-?tale\\s+sign)\\s*:",
  "detective label before the evidence — the log line is the evidence (entry 8)"
 ],
 [
  "staging",
  "\\bthe\\s+(?:verdict|results?|numbers)\\s+(?:is|are)\\s+in\\b",
  "announcer opening — state the result (entry 8)"
 ],
 [
  "chatbot",
  "\\bI'?d\\s+be\\s+(?:happy|glad|delighted)\\s+to\\b|\\blet\\s+me\\s+go\\s+ahead\\s+and\\b|\\bas\\s+an\\s+AI(?:\\s+language)?\\s+model\\b",
  "service-desk opener — start with the answer (entry 31)"
 ],
 [
  "chatbot",
  "^\\s*(?:You\\s+asked\\s+(?:whether|if|about|for|me|how|what|why)|You'?re\\s+asking|So\\s+you\\s+want)\\b",
  "the question summarized back before the answer (entry 31)"
 ],
 [
  "chatbot",
  "^\\s*(?:Yes|Absolutely|Exactly|Right)\\s*(?:—|–|--)\\s*and\\b",
  "enthusiasm cascade — agreement, dash, twist (entry 31)"
 ],
 [
  "slop",
  "\\b(?:intricate|bolster(?:s|ed|ing)?|vibrant|paradigm\\s+shift|underscor(?:es|ed|ing)\\s+(?:the|a|an|how|that|its|their|this)\\b)",
  "slop vocabulary (entry 20)"
 ],
 [
  "gap-fill",
  "\\b(?:experts?|critics|observers|analysts|commentators)\\s+(?:argue|note|suggest|point\\s+out|have\\s+(?:noted|argued|suggested|pointed\\s+out))\\b|\\bindustry\\s+reports\\s+(?:indicate|suggest|show)\\b|\\bsome\\s+(?:critics|experts|observers)\\b",
  "vague authority — name the source or drop the attribution (entry 33)"
 ],
 [
  "promo",
  "\\bnestled\\s+(?:in|among|between|within|amid)\\b|\\bhidden\\s+gem\\b|\\bbreathtaking\\b|\\bin\\s+the\\s+heart\\s+of\\s+(?:the|downtown)\\b",
  "travel-brochure phrase — say where it is and what is there (entry 59)"
 ],
 [
  "flat-certainty",
  "\\b(?:the\\s+[\\w%.-]+|this|that|it)\\s+(?:is|are|was)\\s+real\\s*(?:[,;.]|\\s+(?:and|but)\\b)",
  "'the X is real' — the number is already the claim; state its limit (entry 43)"
 ],
 [
  "candour",
  "\\b(?:an?|the|my|our)\\s+honest\\s+(?:\\w+\\s+)?(?:gap|number|test|report|answer|version|assessment|summary|read|take|reading|accounting|baseline|comparison|result|estimate|count|figure)\\b",
  "'honest' grading a noun implies the other numbers are not (entry 48)"
 ],
 [
  "compressed",
  "\\b(?!(?:pear|heart|bell|diamond|star|wedge|cone|mushroom|crescent|kidney|spoon|saucer|horseshoe|cross|ring|tear|spindle|cigar|banana|dome|bowl|leaf|arrow|oval|almond|sickle|hook|wave|tube|funnel|disc|disk|ball|fork|club|flame|shield)-)[A-Za-z]{4,}-(?:shaped|adjacent)\\b",
  "coined -shaped / -adjacent adjective — say what the thing is (entry 53)"
 ],
 [
  "exhaustive",
  "(?:^|[.!?]\\s+)(?:Most|Many|Several|Nearly\\s+all|Almost\\s+all|The\\s+majority)\\s+(?:of\\s+(?:the|its|our|my|their|these|those)\\s+)?(?:runs?|tests?|cases?|samples?|trials?|seeds?|users?|requests?|queries|questions|models?|items?|prompts?|drafts?|answers?)\\s+(?:were|are|did|failed|passed|finished|ran|came|showed|stayed|had|have|got|hit)\\b",
  "vague quantity — give N of M when the count exists (entry 47)"
 ],
 [
  "throat-clearing",
  "\\bthe\\s+(?:table|diagram|chart|figure|graph)\\s+(?:below|above)\\s+(?:shows|compares|summari[sz]es|illustrates)\\b|\\b(?:below|above)\\s+is\\s+(?:a|the)\\s+(?:table|summary|diagram)\\b",
  "text about the document — state what the table shows (entry 17)"
 ]
]
