// A quote is shown without hashtags: a "# " typed at the start of a line, and tags tacked onto the end as copied from social apps. "#1" and "C#" stay.
// Quotation marks typed around the whole thing are dropped too, because the page draws its own.
export const untag = (text: string) => text.replace(/^[ \t]*#+(?:[ \t]+|$)/gm, "").replace(/(?:(?<=^|\s)#\p{L}[\p{L}\p{M}\p{N}_]*\s*)+$/u, "").trim().replace(/^["\u201C]\s*([^"\u201C\u201D]*?)\s*["\u201D]$/, "$1")
