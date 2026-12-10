import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { SectionIcon, SectionLabel } from '../../components/SectionIcon';
import { AudioLines, Check, Loader2, X, Trash2, Sparkles } from 'lucide-react';
import { readTestInfo } from '../../utils/htmlTestInfo';
import AdminDictations from './AdminDictations';

const TYPE_META = {
  reading: { label: 'Reading', blurb: 'Upload the HTML file exactly as-is — scored automatically from its built-in answer key.' },
  listening: { label: 'Listening', blurb: 'Upload the HTML file exactly as-is, plus an audio link — scored automatically.' },
  writing: { label: 'Writing', blurb: 'No file needed — just add the task prompt(s) below. Students type their response and it goes to your Review Queue for grading.' }
};

export default function AdminTests() {
  const [tests, setTests] = useState([]);
  const [mocks, setMocks] = useState([]);
  const [type, setType] = useState('reading');
  const [title, setTitle] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [mockId, setMockId] = useState('');
  const [duration, setDuration] = useState('');
  const [file, setFile] = useState(null);
  const [titleTouched, setTitleTouched] = useState(false);
  const [detected, setDetected] = useState(null);      // what was read from a single file
  const [bulk, setBulk] = useState([]);                 // [{ file, title, part, audio, status, error }]
  const [readingVariant, setReadingVariant] = useState('academic');
  const [partScope, setPartScope] = useState('full');   // 'full' | 'part' — reading/listening only
  const [partNumber, setPartNumber] = useState(1);

  // writing-only fields
  const [writingTasks, setWritingTasks] = useState('both');
  const [task1Prompt, setTask1Prompt] = useState('');
  const [task1Image, setTask1Image] = useState(null);
  const [task2Prompt, setTask2Prompt] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [replacingId, setReplacingId] = useState(null);
  const [replaceError, setReplaceError] = useState('');

  function refresh() {
    api.listTests().then(setTests);
    api.listMocks().then(setMocks);
  }
  useEffect(refresh, []);
  useEffect(() => { setBulk([]); setDetected(null); setFile(null); setTitleTouched(false); }, [type]);

  function resetForm(formEl) {
    setTitle(''); setAudioUrl(''); setFile(null); setMockId(''); setDuration(''); setReadingVariant('academic');
    setWritingTasks('both'); setTask1Prompt(''); setTask1Image(null); setTask2Prompt('');
    setPartScope('full'); setPartNumber(1);
    setTitleTouched(false); setDetected(null); setBulk([]);
    formEl?.reset();
  }

  // Pick one or many HTML files. One file: fill in title / passage / audio
  // from it. Several: list them so each can be checked, then upload all.
  async function pickFiles(list) {
    const files = Array.from(list || []).filter(f => /\.html?$/i.test(f.name));
    setError('');
    if (files.length <= 1) {
      const f = files[0] || null;
      setFile(f); setBulk([]); setDetected(null);
      if (!f) return;
      try {
        const info = await readTestInfo(f, type);
        setDetected(info);
        if (!titleTouched || !title) setTitle(info.title);
        if (info.part) { setPartNumber(info.part); if (partScope !== 'part' && /passage|part|section/i.test(f.name + info.title)) setPartScope('part'); }
        if (type === 'listening' && info.audio && !audioUrl) setAudioUrl(info.audio);
      } catch { /* keep manual entry */ }
      return;
    }
    setFile(null);
    const rows = await Promise.all(files.map(async f => {
      try { const info = await readTestInfo(f, type); return { file: f, title: info.title, part: info.part || 1, audio: info.audio || '', number: info.number, status: 'ready' }; }
      catch { return { file: f, title: f.name.replace(/\.[^.]+$/, ''), part: 1, audio: '', number: null, status: 'ready' }; }
    }));
    rows.sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9) || a.file.name.localeCompare(b.file.name, undefined, { numeric: true }));
    setBulk(rows);
    if (rows.some(r => /passage|part|section/i.test(r.file.name + r.title))) setPartScope('part');
  }
  const setRow = (i, patch) => setBulk(b => b.map((r, j) => j === i ? { ...r, ...patch } : r));

  async function uploadAll(formEl) {
    const missing = bulk.findIndex(r => !r.title.trim());
    if (missing >= 0) { setError(`File ${missing + 1} needs a title.`); return; }
    setBusy(true); setError('');
    let failed = 0;
    for (let i = 0; i < bulk.length; i++) {
      const r = bulk[i];
      if (r.status === 'done') continue;
      setRow(i, { status: 'uploading', error: '' });
      try {
        const fd = new FormData();
        fd.append('type', type);
        fd.append('title', r.title.trim());
        fd.append('file', r.file);
        if (type === 'listening' && (r.audio || audioUrl)) fd.append('audio_url', r.audio || audioUrl);
        if (type === 'reading') fd.append('reading_variant', readingVariant);
        fd.append('part_scope', partScope);
        if (partScope === 'part') fd.append('part_number', String(r.part || 1));
        if (duration) fd.append('duration_minutes', duration);
        if (mockId) fd.append('mock_id', mockId);
        await api.uploadTest(fd);
        setRow(i, { status: 'done' });
      } catch (err) { failed++; setRow(i, { status: 'error', error: err.message }); }
    }
    setBusy(false);
    refresh();
    if (!failed) { resetForm(formEl); }
    else setError(`${failed} file${failed > 1 ? 's' : ''} could not be uploaded — fix and press Upload again (finished ones are skipped).`);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (bulk.length > 1 && type !== 'writing') { await uploadAll(e.target); return; }
    if (!title) { setError('Title is required'); return; }

    if (type === 'writing') {
      const needsTask1 = writingTasks === 'task1' || writingTasks === 'both';
      const needsTask2 = writingTasks === 'task2' || writingTasks === 'both';
      if (needsTask1 && !task1Prompt) { setError('Task 1 prompt is required'); return; }
      if (needsTask2 && !task2Prompt) { setError('Task 2 question is required'); return; }
      setBusy(true);
      try {
        const fd = new FormData();
        fd.append('title', title);
        fd.append('writing_tasks', writingTasks);
        if (needsTask1) fd.append('task1_prompt', task1Prompt);
        if (needsTask1 && task1Image) fd.append('task1_image', task1Image);
        if (needsTask2) fd.append('task2_prompt', task2Prompt);
        if (duration) fd.append('duration_minutes', duration);
        if (mockId) fd.append('mock_id', mockId);
        await api.createWritingTest(fd);
        resetForm(e.target);
        refresh();
      } catch (err) { setError(err.message); } finally { setBusy(false); }
      return;
    }

    if (!file) { setError('Title and file are required'); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('type', type);
      fd.append('title', title);
      fd.append('file', file);
      if (type === 'listening' && audioUrl) fd.append('audio_url', audioUrl);
      if (type === 'reading') fd.append('reading_variant', readingVariant);
      fd.append('part_scope', partScope);
      if (partScope === 'part') fd.append('part_number', String(partNumber));
      if (duration) fd.append('duration_minutes', duration);
      if (mockId) fd.append('mock_id', mockId);
      await api.uploadTest(fd);
      resetForm(e.target);
      refresh();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function remove(id) {
    if (!confirm('Delete this test? Existing attempts will remain in analytics but the test file will be removed.')) return;
    await api.deleteTest(id);
    refresh();
  }

  async function reassignMock(testId, newMockId) {
    await api.setTestMock(testId, newMockId || null);
    refresh();
  }

  async function changeScope(testId, value) {
    // value is 'full' or 'part-N'
    const scope = value === 'full' ? 'full' : 'part';
    const num = value === 'full' ? null : parseInt(value.split('-')[1], 10);
    await api.setTestPart(testId, scope, num);
    refresh();
  }

  async function replaceFile(testId, fileList) {
    const newFile = fileList[0];
    if (!newFile) return;
    setReplaceError('');
    setReplacingId(testId);
    try {
      const fd = new FormData();
      fd.append('file', newFile);
      await api.replaceTestFile(testId, fd);
      refresh();
    } catch (err) {
      setReplaceError(err.message);
    } finally {
      setReplacingId(null);
    }
  }

  const meta = TYPE_META[type];
  const needsTask1 = writingTasks === 'task1' || writingTasks === 'both';
  const needsTask2 = writingTasks === 'task2' || writingTasks === 'both';

  const [backfillBusy, setBackfillBusy] = useState(false);
  const [backfillResult, setBackfillResult] = useState(null);

  async function runBackfill() {
    if (!window.confirm('This re-scans every old reading/listening attempt and tags its questions by type. It can take a while on a large history. Continue?')) return;
    setBackfillBusy(true);
    setBackfillResult(null);
    try {
      const r = await api.backfillQtypes();
      setBackfillResult(r);
    } catch (err) {
      setBackfillResult({ error: err.message });
    } finally {
      setBackfillBusy(false);
    }
  }

  const tabs = (
    <div className="type-tabs">
      {Object.keys(TYPE_META).map(t => (
        <button type="button" key={t} className={'type-tab' + (type === t ? ' active' : '')} onClick={() => { setType(t); setError(''); setPartScope('full'); setPartNumber(1); }}>
          <span className="type-tab-icon"><SectionIcon type={t} size={15} /></span>{TYPE_META[t].label}
        </button>
      ))}
      <button type="button" className={'type-tab' + (type === 'dictation' ? ' active' : '')} onClick={() => { setType('dictation'); setError(''); }}>
        <span className="type-tab-icon"><AudioLines size={15} strokeWidth={2} /></span>Dictation
      </button>
    </div>
  );

  if (type === 'dictation') {
    return (
      <div>
        <div className="topbar-row"><div className="welcome-title">Tests</div></div>
        <AdminDictations tabs={tabs} />
      </div>
    );
  }

  return (
    <div>
      <div className="topbar-row">
        <div className="welcome-title">Tests</div>
        <button type="button" className="btn secondary" onClick={runBackfill} disabled={backfillBusy}>
          {backfillBusy ? 'Backfilling…' : 'Backfill question types for old attempts'}
        </button>
      </div>
      {backfillResult && (
        <div className="card" style={{ marginBottom: 18, fontSize: 13 }}>
          {backfillResult.error ? (
            <span style={{ color: 'var(--bad)' }}>Backfill failed: {backfillResult.error}</span>
          ) : (
            <span>
              Scanned {backfillResult.attemptsScanned} attempt(s), updated {backfillResult.attemptsUpdated}.
              {backfillResult.testsSkipped.length > 0 && (
                <> {backfillResult.testsSkipped.length} test file(s) couldn't be read (deleted or missing) — those attempts stay unclassified.</>
              )}
            </span>
          )}
        </div>
      )}

      <div className="grid grid-2">
        <div className="card">
          {tabs}
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 12, marginBottom: 16 }}>{meta.blurb}</p>
          {error && <div className="error-text">{error}</div>}

          <form onSubmit={handleSubmit}>
            <div className="field"><label>Title</label>
              <input className="input" value={title} onChange={e => { setTitle(e.target.value); setTitleTouched(true); }} placeholder={bulk.length > 1 ? 'Each file gets its own title below' : 'e.g. Day 36 — Native Species'} disabled={bulk.length > 1} />
              {detected && !bulk.length && <div className="field-hint"><Sparkles size={11} style={{ verticalAlign: -1 }} /> Title{detected.part ? `, ${type === 'reading' ? 'passage' : 'part'} ${detected.part}` : ''}{detected.audio ? ' and audio link' : ''} read from the file — change anything that's wrong.</div>}
            </div>

            {type === 'listening' && (
              <div className="field"><label>Audio URL (Google Drive link or direct file URL)</label>
                <input className="input" value={audioUrl} onChange={e => setAudioUrl(e.target.value)} placeholder="https://drive.google.com/file/d/.../view?usp=sharing" />
                <div className="field-hint">Paste a Google Drive share link (sharing set to "Anyone with the link") or any direct audio file URL.</div>
              </div>
            )}

            {type === 'reading' && (
              <div className="field"><label>Reading type</label>
                <div className="segmented">
                  <button type="button" className={readingVariant === 'academic' ? 'active' : ''} onClick={() => setReadingVariant('academic')}>Academic</button>
                  <button type="button" className={readingVariant === 'general' ? 'active' : ''} onClick={() => setReadingVariant('general')}>General Training</button>
                </div>
                <div className="field-hint">Determines which official band-score conversion table is used — General Training Reading scores more leniently than Academic at the same raw score.</div>
              </div>
            )}

            {(type === 'reading' || type === 'listening') && (
              <div className="field"><label>Scope</label>
                <div className="segmented">
                  <button type="button" className={partScope === 'full' ? 'active' : ''} onClick={() => setPartScope('full')}>Full Test</button>
                  <button type="button" className={partScope === 'part' ? 'active' : ''} onClick={() => setPartScope('part')}>
                    Single {type === 'reading' ? 'Passage' : 'Part'}
                  </button>
                </div>
                {partScope === 'part' && bulk.length <= 1 && (
                  <div className="segmented" style={{ marginTop: 8 }}>
                    {(type === 'reading' ? [1, 2, 3] : [1, 2, 3, 4]).map(n => (
                      <button type="button" key={n} className={partNumber === n ? 'active' : ''} onClick={() => setPartNumber(n)}>
                        {type === 'reading' ? `Passage ${n}` : `Part ${n}`}
                      </button>
                    ))}
                  </div>
                )}
                <div className="field-hint">
                  Upload the whole test, or just one {type === 'reading' ? 'passage' : 'part'} at a time so students can drill it on its own — tag which one it is below.
                </div>
              </div>
            )}

            {type !== 'writing' && (
              <div className="field"><label>Test HTML file(s)</label>
                <input className="input" type="file" accept=".html,.htm" multiple onChange={e => pickFiles(e.target.files)} />
                <div className="field-hint">Choose several files at once to add them all in one go — titles{partScope === 'part' ? ` and ${type === 'reading' ? 'passage' : 'part'} numbers` : ''} are read from each file.</div>
              </div>
            )}

            {bulk.length > 1 && type !== 'writing' && (
              <div className="bulk-list">
                <div className="bulk-head"><strong>{bulk.length} files</strong><span>{bulk.filter(r => r.status === 'done').length} uploaded</span></div>
                {bulk.map((r, i) => (
                  <div key={i} className={`bulk-row ${r.status}`}>
                    <span className="bulk-n">{r.status === 'done' ? <Check size={13} strokeWidth={3} /> : r.status === 'uploading' ? <Loader2 size={13} className="spin" /> : r.status === 'error' ? <X size={13} strokeWidth={3} /> : i + 1}</span>
                    <div className="bulk-main">
                      <input className="input" value={r.title} onChange={e => setRow(i, { title: e.target.value })} disabled={r.status === 'done' || busy} />
                      <small title={r.file.name}>{r.file.name}{r.error ? ` — ${r.error}` : ''}</small>
                      {type === 'listening' && (
                        <input className="input bulk-audio" value={r.audio} onChange={e => setRow(i, { audio: e.target.value })} placeholder={audioUrl ? 'Uses the audio link above' : 'Audio link for this file'} disabled={r.status === 'done' || busy} />
                      )}
                    </div>
                    {partScope === 'part' && (
                      <select className="input bulk-part" value={r.part} onChange={e => setRow(i, { part: Number(e.target.value) })} disabled={r.status === 'done' || busy}>
                        {(type === 'reading' ? [1, 2, 3] : [1, 2, 3, 4]).map(n => <option key={n} value={n}>{type === 'reading' ? `Passage ${n}` : `Part ${n}`}</option>)}
                      </select>
                    )}
                    {r.status !== 'done' && !busy && <button type="button" className="cadm-mini" onClick={() => setBulk(b => b.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 size={13} /></button>}
                  </div>
                ))}
              </div>
            )}

            {type === 'writing' && (
              <>
                <div className="field"><label>Which task(s)?</label>
                  <div className="segmented">
                    <button type="button" className={writingTasks === 'task1' ? 'active' : ''} onClick={() => setWritingTasks('task1')}>Task 1 only</button>
                    <button type="button" className={writingTasks === 'task2' ? 'active' : ''} onClick={() => setWritingTasks('task2')}>Task 2 only</button>
                    <button type="button" className={writingTasks === 'both' ? 'active' : ''} onClick={() => setWritingTasks('both')}>Both</button>
                  </div>
                </div>

                {needsTask1 && (
                  <div className="task-block">
                    <div className="task-block-title">Task 1</div>
                    <div className="field"><label>Task 1 image (chart, graph, diagram, or letter prompt)</label>
                      <input className="input" type="file" accept="image/*" onChange={e => setTask1Image(e.target.files[0])} />
                      <div className="field-hint">Optional — leave empty for a text-only Task 1 (e.g. a letter prompt with no image).</div>
                    </div>
                    <div className="field"><label>Task 1 prompt / instructions</label>
                      <textarea className="input" rows={4} value={task1Prompt} onChange={e => setTask1Prompt(e.target.value)}
                        placeholder="The chart below shows... Summarise the information by selecting and reporting the main features..." /></div>
                  </div>
                )}

                {needsTask2 && (
                  <div className="task-block">
                    <div className="task-block-title">Task 2</div>
                    <div className="field"><label>Task 2 question</label>
                      <textarea className="input" rows={4} value={task2Prompt} onChange={e => setTask2Prompt(e.target.value)}
                        placeholder="Some people believe that... To what extent do you agree or disagree?" /></div>
                  </div>
                )}
              </>
            )}

            <div className="field"><label>Time limit (minutes)</label>
              <input className="input" type="number" min="1" value={duration} onChange={e => setDuration(e.target.value)}
                placeholder={type === 'reading' ? '60' : type === 'listening' ? '30' : '60'} />
              <div className="field-hint">A countdown timer is shown to the student; the test auto-submits when it reaches zero. Leave blank for no limit.</div>
            </div>

            <div className="field"><label>Attach to a mock bundle (optional)</label>
              <select className="input" value={mockId} onChange={e => setMockId(e.target.value)}>
                <option value="">— Standalone test —</option>
                {mocks.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
              </select>
            </div>
            <button className="btn" disabled={busy}>{busy ? (bulk.length > 1 ? `Uploading ${bulk.filter(r => r.status === 'done').length + 1} of ${bulk.length}…` : 'Saving…') : type === 'writing' ? 'Create writing test' : bulk.length > 1 ? `Upload all ${bulk.filter(r => r.status !== 'done').length} files` : 'Upload test'}</button>
          </form>
        </div>

        <div className="card">
          <h3>All tests ({tests.length})</h3>
          {replaceError && <div className="error-text">{replaceError}</div>}
          <table className="simple-table">
            <thead><tr><th>Title</th><th>Type</th><th>Scope</th><th>Timer</th><th>Mock</th><th></th></tr></thead>
            <tbody>
              {tests.map(t => (
                <tr key={t.id}>
                  <td style={{ minWidth: 160, fontWeight: 600 }}>{t.title}</td>
                  <td><SectionLabel type={t.type} label={TYPE_META[t.type]?.label + (t.type === 'reading' && t.reading_variant === 'general' ? ' (GT)' : '')} /></td>
                  <td>
                    {t.type === 'writing' ? (
                      t.writing_tasks === 'task1' ? 'Task 1 only' : t.writing_tasks === 'task2' ? 'Task 2 only' : 'Full test'
                    ) : (
                      <select
                        className="input"
                        value={t.part_scope === 'part' ? `part-${t.part_number}` : 'full'}
                        onChange={e => changeScope(t.id, e.target.value)}
                      >
                        <option value="full">Full test</option>
                        {(t.type === 'reading' ? [1, 2, 3] : [1, 2, 3, 4]).map(n => (
                          <option key={n} value={`part-${n}`}>{t.type === 'reading' ? `Passage ${n}` : `Part ${n}`}</option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>{t.duration_minutes ? `${t.duration_minutes} min` : '—'}</td>
                  <td>
                    <select
                      className="input"
                      value={t.mock_id || ''}
                      onChange={e => reassignMock(t.id, e.target.value)}
                    >
                      <option value="">— Standalone —</option>
                      {mocks.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
                    </select>
                  </td>
                  <td><div className="row-actions">
                    {t.type !== 'writing' && (
                      <label
                        className="btn secondary sm"
                        style={{ margin: 0, cursor: replacingId === t.id ? 'default' : 'pointer', opacity: replacingId === t.id ? 0.6 : 1 }}
                        title="Upload a new HTML file to replace this test's content — title, mock attachment, timer, and past attempts are kept"
                      >
                        {replacingId === t.id ? 'Uploading…' : 'Replace file'}
                        <input
                          type="file"
                          accept=".html"
                          style={{ display: 'none' }}
                          disabled={replacingId === t.id}
                          onChange={e => replaceFile(t.id, e.target.files)}
                        />
                      </label>
                    )}
                    <button className="btn danger sm" onClick={() => remove(t.id)}>Delete</button>
                  </div></td>
                </tr>
              ))}
              {tests.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-muted)' }}>No tests uploaded yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
