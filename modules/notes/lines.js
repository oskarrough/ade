export const TICK = /^(\s*)[-*] \[([ xX])\]\s?(.*)$/

/** A line as the note shows it: a box to tick, a heading, or words */
export const lineOf = (line) => {
	const tick = line.match(TICK)
	if (tick) return { tick: true, done: tick[2] !== ' ', text: tick[3] }
	const heading = line.match(/^#+\s+(.*)$/)
	if (heading) return { heading: true, text: heading[1] }
	return { text: line }
}
