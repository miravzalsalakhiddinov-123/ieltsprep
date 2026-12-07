import { Fragment, useEffect, useState } from 'react';
import { BookMarked, Download, Eye, X, Search } from 'lucide-react';
import { api } from '../../api/client';

const when = d => d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

// "Vocabulary = Success": who started the book, in which language, how far
// they are — change a student's language, read their examples, get PDFs.
export default function AdminVocabBook() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);       // student id
  const [detail, setDetail] = useState(null);
  const [view, setView] = useState(null);       // { student, test }
  const [msg, setMsg] = useState('');
  const load = () => api.adminVocabBookStudents().then(setD).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);

  async function setLang(st, lang) {
    if (st.lang && lang && lang !== st.lang && !window.confirm(`Switch ${st.name} to ${lang === 'uz' ? 'Uzbek' : 'Russian'} translations? Their examples stay.`)) return;
    if (st.lang && !lang && !window.confirm(`Reset ${st.name}'s language? They will choose again next time (their examples stay).`)) return;
    setError('');
    try {
      await api.adminVocabBookSetLang(st.id, lang || null);
      setMsg(`${st.name}: ${lang ? (lang === 'uz' ? 'Uzbek' : 'Russian') : 'language reset'}`);
      setTimeout(() => setMsg(''), 2500);
      load();
    } catch (e) { setError(e.message); }
  }
  async function toggle(st) {
    if (open === st.id) { setOpen(null); return; }
    setOpen(st.id); setDetail(null);
    try { setDetail(await api.adminVocabBookStudent(st.id)); } catch (e) { setError(e.message); }
  }
  async function showTest(st, n) {
    try { setView({ student: st, test: await api.adminVocabBookStudentTest(st.id, n) }); } catch (e) { setError(e.message); }
  }

  const rows = (d?.students || []).filter(s => !q.trim() || [s.name, s.username].some(v => String(v || '').toLowerCase().includes(q.trim().toLowerCase())));
  const started = (d?.students || []).filter(s => s.lang).length;

  return (
    <div>
      <div className="section-head">
        <div>
          <div className="section-head-title">Vocabulary Book</div>
          <div className="section-head-sub">“Vocabulary = Success” — {d ? `${started} student${started === 1 ? '' : 's'} started` : '…'}. Students write their own example for every word; the next word opens only after they do. Change a student’s translation language here.</div>
        </div>
      </div>
      {error && <div className="error-text">{error}</div>}
      {msg && <div className="atr-saved" style={{ marginBottom: 10 }}>{msg}</div>}
      <div className="card">
        <div className="stu-search"><Search size={14} /><input className="input" value={q} onChange={e => setQ(e.target.value)} placeholder="Search student" /></div>
        {!d ? <div className="test-item-skeleton" style={{ height: 200 }} /> : (
          <table className="simple-table vbA-table">
            <thead><tr><th>Student</th><th>Language</th><th>Tests finished</th><th>Examples</th><th>Last active</th><th></th></tr></thead>
            <tbody>
              {rows.map(st => (
                <Fragment key={st.id}>
                  <tr className={st.lang ? '' : 'vbA-idle'}>
                    <td style={{ fontWeight: 600 }}>{st.name}<small className="vbA-user">{st.username}</small></td>
                    <td>
                      <select className="input vbA-lang" value={st.lang || ''} onChange={e => setLang(st, e.target.value)}>
                        <option value="">Not started</option>
                        <option value="uz">Uzbek</option>
                        <option value="ru">Russian</option>
                      </select>
                    </td>
                    <td>
                      {st.lang ? <span className="vbA-prog"><b>{st.tests_done}</b>/{d.total_tests}<span className="vb-bar"><span style={{ width: `${(st.tests_done / d.total_tests) * 100}%` }} /></span></span> : '—'}
                    </td>
                    <td>{st.examples || '—'}</td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 13 }}>{when(st.last_active)}</td>
                    <td>{st.examples > 0 && <button className="btn secondary sm" onClick={() => toggle(st)}>{open === st.id ? 'Hide' : 'Tests'}</button>}</td>
                  </tr>
                  {open === st.id && (
                    <tr className="result-detail-row"><td colSpan={6}>
                      {!detail ? <div className="test-item-skeleton" style={{ height: 60 }} /> : (
                        <div className="vbA-tests">
                          {detail.tests.map(t => (
                            <div key={t.n} className={`vbA-test${t.completed_at ? ' done' : ''}`}>
                              <strong>Test {t.n}</strong>
                              <small>{t.written}/{t.total} words{t.completed_at ? ` · finished ${new Date(t.completed_at).toLocaleDateString()}` : ''}</small>
                              <span className="row-actions">
                                <button className="cadm-mini" title="Read examples" onClick={() => showTest(st, t.n)}><Eye size={13} /></button>
                                <a className="cadm-mini" title="Download PDF" href={api.adminVocabBookPdfUrl(st.id, t.n)}><Download size={13} /></a>
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td></tr>
                  )}
                </Fragment>
              ))}
              {rows.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--text-muted)' }}>No students found.</td></tr>}
            </tbody>
          </table>
        )}
      </div>

      {view && (
        <div className="modal-overlay" onClick={() => setView(null)}>
          <div className="modal-panel vbA-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-panel-head">
              <strong><BookMarked size={15} /> {view.student.name} · Test {view.test.n} · {view.test.written}/{view.test.total} words</strong>
              <span className="row-actions">
                <a className="btn secondary sm" href={api.adminVocabBookPdfUrl(view.student.id, view.test.n)}><Download size={13} /> PDF</a>
                <button className="cadm-mini" onClick={() => setView(null)}><X size={15} /></button>
              </span>
            </div>
            <div className="vbA-list">
              {view.test.words.map(w => (
                <div key={w.n} className="vbA-item">
                  <span className="vb-n">{w.n}</span>
                  <span className="vb-word"><b>{w.en}</b><small>{w.tr}</small></span>
                  <span className="vbA-ex">{w.example}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
