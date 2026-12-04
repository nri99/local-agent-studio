# Document summary
Summarize a Word, PDF, PowerPoint or Excel file for a busy reader.

1. read_document on the file. For long files use find with phrases separated by | to locate fees, notice, termination, deadlines or other requested clauses across the entire document. Follow every returned search offset; these excerpts do not establish a complete summary. For a whole-document summary also keep reading normal offset windows until you have covered the document. Keep page/character locations with key clauses.
2. Images/scanned pages use Windows OCR through read_document; preserve page/line locations, verify important figures, and report unrecognized/unread pages. VTT/SRT files retain cue timestamps and gap coverage; a description is not a transcript and caption gaps are not proof of missing speech.
3. Note the document's purpose, audience, key decisions, numbers, dates, owners and deadlines.
4. Write the summary:
   - One-line purpose
   - Key points (5-8 bullets)
   - Decisions and action items (who, what, when) if any
   - Open questions or anything unclear
5. Quote figures exactly as written in the document.
6. Save it as a new file next to the original (name-summary.docx with create_document) only if the user asked for a file; otherwise answer in chat.
