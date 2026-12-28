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
  "slop",
  "\\b(?:delve|tapestry|testament to|navigate the complexities|in today'?s fast[- ]paced|realm of|robust|seamless|leverage|utilize|crucial|pivotal|myriad|plethora|elevate|unlock the|harness the|embark|dive deep|at the end of the day|meticulous(?:ly)?|multifaceted|bustling|commendable|ever-evolving|interplay|garner(?:s|ed|ing)?)\\b",
  "slop vocabulary"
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
  "throat-clearing",
  "\\bthe\\s+(?:table|diagram|chart|figure|graph)\\s+(?:below|above)\\s+(?:shows|compares|summari[sz]es|illustrates)\\b|\\b(?:below|above)\\s+is\\s+(?:a|the)\\s+(?:table|summary|diagram)\\b",
  "text about the document — state what the table shows (entry 17)"
 ]
]
