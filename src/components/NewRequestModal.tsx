import { useEffect, useState } from 'react';
import { CATEGORIES, SEVERITIES, type Category, type Customer, type DuplicateMatch, type Severity, type Ticket } from '../../shared/types';
import { api, type PriorityPreview } from '../api';
import { pretty, scoreClass } from '../util';
import { Modal, ScoreBreakdown, SlaPill } from './ui';
import { DuplicateHeading, DuplicateList } from './Duplicates';

export default function NewRequestModal({ customers, onClose, onCreated, onOpenTicket }: {
  customers: Customer[]; onClose: () => void; onCreated: (t: Ticket) => void; onOpenTicket: (ref: string) => void;
}) {
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? 0);
  const [category, setCategory] = useState<Category>('BUG');
  const [severity, setSeverity] = useState<Severity>('MEDIUM');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [preview, setPreview] = useState<PriorityPreview | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    api.preview({ customerId, category, severity }).then((p) => live && setPreview(p)).catch(() => {});
    return () => { live = false; };
  }, [customerId, category, severity]);

  // Check for already-reported issues as the user types (debounced; stale responses are ignored).
  useEffect(() => {
    if (title.trim().length < 4) { setDuplicates([]); return; }
    let live = true;
    const t = setTimeout(() => {
      api.findDuplicates({ title, description, customerId }).then((d) => live && setDuplicates(d)).catch(() => {});
    }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [title, description, customerId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true); setError('');
    try { onCreated(await api.createTicket({ title, description, category, severity, customerId })); }
    catch (err) { setError((err as Error).message); setSaving(false); }
  };

  const field = 'mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm';
  return (
    <Modal title="New Request" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm font-medium">Customer
          <select className={field} value={customerId} onChange={(e) => setCustomerId(Number(e.target.value))}>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({pretty(c.tier)})</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium">Category
            <select className={field} value={category} onChange={(e) => setCategory(e.target.value as Category)}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{pretty(c)}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">Severity
            <select className={field} value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
              {SEVERITIES.map((s) => <option key={s} value={s}>{pretty(s)}</option>)}
            </select>
          </label>
        </div>
        <label className="block text-sm font-medium">Title
          <input required maxLength={200} className={field} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Short summary of the problem" />
        </label>
        <label className="block text-sm font-medium">Description
          <textarea required rows={4} maxLength={4000} className={field} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>

        {duplicates.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3" aria-live="polite">
            <DuplicateHeading text={duplicates.some((d) => d.level === 'LIKELY') ? 'This may already be reported' : 'Similar tickets exist'} />
            <p className="mb-2 text-xs text-amber-900">Check these before creating a new ticket. Click one to open it.</p>
            <DuplicateList matches={duplicates} onOpen={onOpenTicket} />
          </div>
        )}

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3" aria-live="polite">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Live priority &amp; SLA</span>
            {preview && <SlaPill ticket={{ slaDeadline: preview.slaDeadline, status: 'OPEN' }} now={Date.now()} />}
          </div>
          {preview ? (
            <div className="flex gap-4">
              <div className={`grid h-14 w-14 shrink-0 place-items-center rounded-xl text-xl font-bold ${scoreClass(preview.score)}`}>{preview.score}</div>
              <div className="flex-1"><ScoreBreakdown reasons={preview.reasons} score={preview.score} /></div>
            </div>
          ) : <p className="text-sm text-slate-500">Calculating…</p>}
        </div>

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50">Cancel</button>
          <button disabled={saving} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
            {saving ? 'Creating…' : duplicates.some((d) => d.level === 'LIKELY') ? 'Create anyway' : 'Create ticket'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
