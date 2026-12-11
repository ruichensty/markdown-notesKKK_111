import { memo, useState } from "react";
import type { AgentNote } from "@utils/noteAgent";
import type { AiNoteReference } from "@utils/aiNoteReference";
import { collectHeadings } from "@utils/aiNoteActions";

export const AiNoteReferencePicker = memo(function AiNoteReferencePicker({
  notes,
  value,
  onChange,
  disabled,
}: {
  notes: AgentNote[];
  value: AiNoteReference | null;
  onChange: (value: AiNoteReference) => void;
  disabled: boolean;
}) {
  const [query, setQuery] = useState("");
  const selected = notes.find(note => note.id === value?.noteId);
  const filtered = notes.filter(
    note =>
      note.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) ||
      note.id === value?.noteId
  );
  const headings = selected ? collectHeadings(selected.content) : [];
  const lineCount = selected?.content.split("\n").length ?? 0;
  return (
    <fieldset className="ai-reference-picker" disabled={disabled}>
      <legend>指定笔记分析</legend>
      <input
        className="settings-ai-input"
        type="search"
        aria-label="搜索要分析的笔记"
        placeholder="搜索笔记标题…"
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
      <label>
        <span>笔记</span>
        <select
          className="settings-ai-select"
          aria-label="选择要分析的笔记"
          title={selected?.title || "选择要分析的笔记"}
          value={value?.noteId ?? ""}
          onChange={event => {
            const note = notes.find(note => note.id === event.target.value);
            if (note)
              onChange({
                noteId: note.id,
                range: "full",
                sectionStart: null,
                startLine: 1,
                endLine: note.content.split("\n").length,
              });
          }}
        >
          <option value="" disabled>
            {notes.length ? "请选择笔记" : "暂无可用笔记"}
          </option>
          {value && !selected && <option value={value.noteId}>所选笔记已不可用</option>}
          {filtered.map(note => (
            <option key={note.id} value={note.id}>
              {note.title || "未命名笔记"}
            </option>
          ))}
        </select>
      </label>
      {selected && value && (
        <>
          <label>
            <span>分析范围</span>
            <select
              className="settings-ai-select"
              aria-label="指定笔记的分析范围"
              value={value.range}
              onChange={event =>
                onChange({
                  ...value,
                  range: event.target.value as AiNoteReference["range"],
                  sectionStart: headings[0]?.index ?? null,
                })
              }
            >
              <option value="full">整篇笔记</option>
              <option value="section" disabled={!headings.length}>
                指定章节{!headings.length ? "（没有 Markdown 标题）" : ""}
              </option>
              <option value="lines">指定行范围</option>
            </select>
          </label>
          {value.range === "section" && (
            <select
              className="settings-ai-select"
              aria-label="选择分析章节"
              value={value.sectionStart ?? ""}
              onChange={event => onChange({ ...value, sectionStart: Number(event.target.value) })}
            >
              <option value="" disabled>
                请选择章节
              </option>
              {headings.map(heading => (
                <option
                  key={heading.index}
                  value={heading.index}
                >{`${"　".repeat(heading.level - 1)}${heading.text}`}</option>
              ))}
            </select>
          )}
          {value.range === "lines" && (
            <div className="ai-reference-lines">
              <label>
                <span>起始行</span>
                <input
                  className="settings-ai-input"
                  aria-label="分析起始行"
                  type="number"
                  min={1}
                  max={lineCount}
                  value={Number.isFinite(value.startLine) ? value.startLine : ""}
                  onChange={event => onChange({ ...value, startLine: Number(event.target.value) })}
                />
              </label>
              <span>至</span>
              <label>
                <span>结束行</span>
                <input
                  className="settings-ai-input"
                  aria-label="分析结束行"
                  type="number"
                  min={1}
                  max={lineCount}
                  value={Number.isFinite(value.endLine) ? value.endLine : ""}
                  onChange={event => onChange({ ...value, endLine: Number(event.target.value) })}
                />
              </label>
              <small>共 {lineCount} 行</small>
            </div>
          )}
        </>
      )}
      <p>仅引用所选范围，不切换编辑器中的笔记。</p>
    </fieldset>
  );
});
