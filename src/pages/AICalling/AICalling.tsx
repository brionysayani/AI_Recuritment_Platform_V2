import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileAudio,
  Loader2,
  PhoneCall,
  Search,
  Signal,
  UserRoundCheck,
  X,
} from 'lucide-react';
import styles from './AICalling.module.css';
import {
  buildRetellCallingStats,
  fetchRetellCallLogs,
  formatCallDuration,
  normalizeCallStatus,
  type RetellCallLogRow,
} from '../../services/retellCalling';

type StatusFilter = 'all' | 'active' | 'completed' | 'failed' | 'voicemail';
type TranscriptSpeaker = 'agent' | 'candidate' | 'system';

interface TranscriptTurn {
  id: string;
  speaker: TranscriptSpeaker;
  label: string;
  text: string;
}

type JsonLike = Record<string, unknown>;

function initials(name: string) {
  return name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function candidateName(row: RetellCallLogRow) {
  return row.candidate?.full_name ?? row.cv_evaluation?.parsed_name ?? 'Unknown candidate';
}

function candidateEmail(row: RetellCallLogRow) {
  return row.candidate?.email ?? row.cv_evaluation?.parsed_email ?? 'No email captured';
}

function candidatePhone(row: RetellCallLogRow) {
  return row.to_number ?? row.candidate?.phone ?? row.cv_evaluation?.parsed_phone ?? 'No phone number';
}

function projectTitle(row: RetellCallLogRow) {
  return row.hiring_project?.title ?? 'No project linked';
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return '-';
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatAvailability(value: boolean | null | undefined) {
  if (value === true) return 'Confirmed';
  if (value === false) return 'Not confirmed';
  return '-';
}

function confidenceLabel(value: number | null | undefined) {
  if (typeof value !== 'number') return '-';
  return `${value}%`;
}

function isRecord(value: unknown): value is JsonLike {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function transcriptFromArray(value: unknown[]) {
  const parts = value
    .map((item) => {
      if (typeof item === 'string') return item;
      if (!isRecord(item)) return '';

      const speaker = item.role ?? item.speaker ?? item.sender ?? item.user ?? item.name;
      const text = item.content ?? item.text ?? item.message ?? item.transcript;
      if (typeof text !== 'string' || !text.trim()) return '';
      return typeof speaker === 'string' && speaker.trim() ? `${speaker}: ${text}` : text;
    })
    .filter(Boolean);

  return parts.join('\n');
}

function findTranscriptInMetadata(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return transcriptFromArray(value).trim();
  if (!isRecord(value)) return '';

  const directKeys = [
    'transcript',
    'transcript_text',
    'transcriptText',
    'conversation_transcript',
    'conversationTranscript',
    'call_transcript',
    'callTranscript',
    'messages',
    'conversation',
    'dialogue',
    'utterances',
  ];

  for (const key of directKeys) {
    const directValue = value[key];
    const transcript = findTranscriptInMetadata(directValue);
    if (transcript) return transcript;
  }

  for (const nestedValue of Object.values(value)) {
    if (nestedValue && typeof nestedValue === 'object' && !Array.isArray(nestedValue)) {
      const transcript = findTranscriptInMetadata(nestedValue);
      if (transcript) return transcript;
    }
  }

  return '';
}

function callTranscript(row: RetellCallLogRow | null) {
  if (!row) return '';
  return (row.transcript?.trim() || findTranscriptInMetadata(row.call_metadata)).trim();
}

function parseTranscript(transcript: string): TranscriptTurn[] {
  const turns: TranscriptTurn[] = [];
  const lines = transcript
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    const match = line.match(/^(Agent|AI|Assistant|Interviewer|User|Candidate|System)\s*:\s*(.*)$/i);

    if (match) {
      const rawSpeaker = match[1].toLowerCase();
      const speaker: TranscriptSpeaker =
        rawSpeaker === 'user' || rawSpeaker === 'candidate'
          ? 'candidate'
          : rawSpeaker === 'system'
            ? 'system'
            : 'agent';

      turns.push({
        id: `${turns.length}-${speaker}`,
        speaker,
        label: speaker === 'candidate' ? 'Candidate' : speaker === 'system' ? 'System' : 'Agent',
        text: match[2].trim(),
      });
    } else if (turns.length > 0) {
      turns[turns.length - 1] = {
        ...turns[turns.length - 1],
        text: `${turns[turns.length - 1].text} ${line}`.trim(),
      };
    } else {
      turns.push({
        id: '0-system',
        speaker: 'system',
        label: 'Transcript',
        text: line,
      });
    }
  }

  return turns;
}

function callTone(status: string) {
  const normalized = normalizeCallStatus(status);
  if (normalized === 'Completed') return styles.statusSuccess;
  if (normalized === 'In Progress' || normalized === 'Ringing' || normalized === 'Initiated') return styles.statusWarning;
  if (normalized === 'Failed' || normalized === 'No Answer') return styles.statusDanger;
  return styles.statusNeutral;
}

function matchesFilter(rowStatus: string, filter: StatusFilter) {
  const status = normalizeCallStatus(rowStatus);
  if (filter === 'all') return true;
  if (filter === 'active') return status === 'In Progress' || status === 'Ringing' || status === 'Initiated';
  if (filter === 'completed') return status === 'Completed';
  if (filter === 'failed') return status === 'Failed' || status === 'No Answer';
  if (filter === 'voicemail') return status === 'Voicemail';
  return true;
}

export default function AICalling() {
  const [callRows, setCallRows] = useState<RetellCallLogRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedCall, setSelectedCall] = useState<RetellCallLogRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const calls = await fetchRetellCallLogs();
      setCallRows(calls);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI call logs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const stats = useMemo(() => buildRetellCallingStats(callRows), [callRows]);

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase();
    return callRows.filter((row) => {
      const searchMatches =
        !q ||
        candidateName(row).toLowerCase().includes(q) ||
        candidateEmail(row).toLowerCase().includes(q) ||
        candidatePhone(row).toLowerCase().includes(q) ||
        projectTitle(row).toLowerCase().includes(q) ||
        row.retell_call_id?.toLowerCase().includes(q) ||
        row.retell_agent_id?.toLowerCase().includes(q) ||
        row.recommended_action?.toLowerCase().includes(q);
      return searchMatches && matchesFilter(row.call_status, statusFilter);
    });
  }, [callRows, search, statusFilter]);

  const selectedTranscript = useMemo(() => callTranscript(selectedCall), [selectedCall]);
  const selectedTranscriptTurns = useMemo(
    () => (selectedTranscript ? parseTranscript(selectedTranscript) : []),
    [selectedTranscript],
  );

  function openCall(call: RetellCallLogRow) {
    setSelectedCall(call);
  }

  function handleCallKeyDown(event: KeyboardEvent<HTMLTableRowElement>, call: RetellCallLogRow) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openCall(call);
    }
  }

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.breadcrumbs}>
          <span>Dashboard</span>
          <ChevronRight size={14} />
          <span className={styles.breadcrumbActive}>AI Call Logs</span>
        </div>

        <div className={styles.titleRow}>
          <div className={styles.titleWrap}>
            <h1>AI call logs</h1>
            <span className={styles.countBadge}>{callRows.length}</span>
          </div>
          <button className={styles.secondaryBtn} onClick={() => void loadData()}>
            <Signal size={15} />
            Refresh
          </button>
        </div>
      </header>

      <section className={styles.pipelineStrip} aria-label="Call log coverage">
        {[
          { label: 'Call outcome', detail: 'Status, timing, duration, and Retell call id', icon: PhoneCall },
          { label: 'Candidate signal', detail: 'Interest, availability, sentiment, and concerns', icon: UserRoundCheck },
          { label: 'Review evidence', detail: 'Summary, highlights, transcript, and recording link', icon: FileAudio },
          { label: 'Next action', detail: 'Recommended action and proposed interview slots', icon: CheckCircle2 },
        ].map((step, index) => {
          const Icon = step.icon;
          return (
            <div className={styles.pipelineStep} key={step.label}>
              <span className={styles.pipelineIndex}>{index + 1}</span>
              <Icon size={17} />
              <div>
                <strong>{step.label}</strong>
                <small>{step.detail}</small>
              </div>
            </div>
          );
        })}
      </section>

      <section className={styles.statsGrid} aria-label="AI call log metrics">
        {[
          { label: 'Total logs', value: stats.total, icon: FileAudio },
          { label: 'In progress', value: stats.inProgress, icon: PhoneCall },
          { label: 'Completed', value: stats.completed, icon: CheckCircle2 },
          { label: 'Avg duration', value: formatCallDuration(stats.averageDurationSeconds), icon: Clock3 },
          { label: 'Interested', value: stats.interested, icon: UserRoundCheck },
          { label: 'Failed/no answer', value: stats.failed + stats.noAnswer, icon: AlertCircle },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <div className={styles.statCard} key={stat.label}>
              <div className={styles.statIcon}><Icon size={19} /></div>
              <div>
                <span>{stat.label}</span>
                <strong>{stat.value}</strong>
              </div>
            </div>
          );
        })}
      </section>

      {error && (
        <div className={styles.errorState}>
          <AlertCircle size={18} />
          <span>{error}</span>
          <button className={styles.secondaryBtn} onClick={() => void loadData()}>Retry</button>
        </div>
      )}

      <section className={styles.tablePanel}>
        <div className={styles.panelToolbar}>
          <div className={styles.panelTitle}>
            <h2>Retell call records</h2>
            <p>{filteredCalls.length} visible from {callRows.length} total logs</p>
          </div>

          <div className={styles.controls}>
            <div className={styles.searchWrap}>
              <Search size={15} className={styles.searchIcon} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search candidate, project, phone, call id, agent..."
              />
            </div>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}>
              <option value="all">All status</option>
              <option value="active">Active/ringing</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed/no answer</option>
              <option value="voicemail">Voicemail</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className={styles.stateBox}>
            <Loader2 size={34} className={styles.spinner} />
            <p>Loading AI call logs...</p>
          </div>
        ) : filteredCalls.length === 0 ? (
          <div className={styles.stateBox}>
            <FileAudio size={38} />
            <h3>No Retell call logs found</h3>
            <p>Call records will appear here when rows exist in retell_call_logs and are visible to your logged-in user.</p>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>Project</th>
                  <th>Status</th>
                  <th>Interest</th>
                  <th>Availability</th>
                  <th>Duration</th>
                  <th>Started</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredCalls.map((row) => (
                  <tr
                    key={row.id}
                    className={styles.clickableRow}
                    onClick={() => openCall(row)}
                    onKeyDown={(event) => handleCallKeyDown(event, row)}
                    tabIndex={0}
                    aria-label={`Open call details for ${candidateName(row)}`}
                  >
                    <td>
                      <div className={styles.identityCell}>
                        <span className={styles.avatar}>{initials(candidateName(row))}</span>
                        <div>
                          <strong>{candidateName(row)}</strong>
                          <small>{candidatePhone(row)}</small>
                        </div>
                      </div>
                    </td>
                    <td>{projectTitle(row)}</td>
                    <td><span className={`${styles.statusBadge} ${callTone(row.call_status)}`}>{normalizeCallStatus(row.call_status)}</span></td>
                    <td>{row.candidate_interest_level ?? '-'}</td>
                    <td>{formatAvailability(row.availability_confirmed)}</td>
                    <td>{formatCallDuration(row.call_duration_seconds)}</td>
                    <td>{formatDateTime(row.initiated_at)}</td>
                    <td><span className={styles.rowAction}>View details</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedCall && (
        <div className={styles.drawerBackdrop} onClick={() => setSelectedCall(null)}>
          <aside className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby="call-detail-title" onClick={(event) => event.stopPropagation()}>
            <header className={styles.drawerHeader}>
              <button className={styles.iconBtn} onClick={() => setSelectedCall(null)} aria-label="Close call details">
                <X size={16} />
              </button>
              <div>
                <span>Retell call details</span>
                <h2 id="call-detail-title">{candidateName(selectedCall)}</h2>
                <p>{projectTitle(selectedCall)} - {candidatePhone(selectedCall)}</p>
              </div>
            </header>

            <div className={styles.drawerBody}>
              <section className={styles.summaryGrid}>
                <div>
                  <span>Status</span>
                  <strong>{normalizeCallStatus(selectedCall.call_status)}</strong>
                </div>
                <div>
                  <span>Duration</span>
                  <strong>{formatCallDuration(selectedCall.call_duration_seconds)}</strong>
                </div>
                <div>
                  <span>Confidence</span>
                  <strong>{confidenceLabel(selectedCall.confidence_score)}</strong>
                </div>
              </section>

              <section className={styles.drawerSection}>
                <h3>Call summary</h3>
                <p>{selectedCall.call_summary || selectedCall.error_message || 'No call summary has been captured yet.'}</p>
              </section>

              <section className={`${styles.drawerSection} ${styles.transcriptSection}`}>
                <div className={styles.sectionHeaderRow}>
                  <h3>Transcript</h3>
                  <span>{selectedTranscriptTurns.length ? `${selectedTranscriptTurns.length} turns` : 'Not captured'}</span>
                </div>
                {selectedTranscriptTurns.length ? (
                  <div className={styles.transcriptList}>
                    {selectedTranscriptTurns.map((turn) => (
                      <article
                        className={`${styles.transcriptTurn} ${
                          turn.speaker === 'candidate'
                            ? styles.transcriptTurnCandidate
                            : turn.speaker === 'system'
                              ? styles.transcriptTurnSystem
                              : styles.transcriptTurnAgent
                        }`}
                        key={turn.id}
                      >
                        <div className={styles.transcriptSpeaker}>{turn.label}</div>
                        <p>{turn.text}</p>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className={styles.transcriptEmpty}>
                    No transcript text is available for this call log.
                  </div>
                )}
              </section>

              <section className={styles.detailGrid}>
                <div><span>Retell call id</span><strong>{selectedCall.retell_call_id ?? '-'}</strong></div>
                <div><span>Retell agent id</span><strong>{selectedCall.retell_agent_id ?? '-'}</strong></div>
                <div><span>From number</span><strong>{selectedCall.from_number ?? '-'}</strong></div>
                <div><span>To number</span><strong>{selectedCall.to_number ?? '-'}</strong></div>
                <div><span>Initiated</span><strong>{formatDateTime(selectedCall.initiated_at)}</strong></div>
                <div><span>Completed</span><strong>{formatDateTime(selectedCall.completed_at)}</strong></div>
                <div><span>Sentiment</span><strong>{selectedCall.overall_sentiment ?? '-'}</strong></div>
                <div><span>Interest level</span><strong>{selectedCall.candidate_interest_level ?? '-'}</strong></div>
                <div><span>Availability</span><strong>{formatAvailability(selectedCall.availability_confirmed)}</strong></div>
                <div><span>Recommended action</span><strong>{selectedCall.recommended_action ?? '-'}</strong></div>
              </section>

              {selectedCall.key_highlights && (
                <section className={styles.drawerSection}>
                  <h3>Key highlights</h3>
                  <p>{selectedCall.key_highlights}</p>
                </section>
              )}

              {selectedCall.candidate_concerns && (
                <section className={styles.drawerSection}>
                  <h3>Candidate concerns</h3>
                  <p>{selectedCall.candidate_concerns}</p>
                </section>
              )}

              {selectedCall.proposed_interview_slots?.length ? (
                <section className={styles.drawerSection}>
                  <h3>Proposed interview slots</h3>
                  <div className={styles.slotList}>
                    {selectedCall.proposed_interview_slots.map((slot) => <span key={slot}>{slot}</span>)}
                  </div>
                </section>
              ) : null}

              {selectedCall.recording_url && (
                <section className={styles.drawerSection}>
                  <h3>Recording</h3>
                  <a className={styles.recordingLink} href={selectedCall.recording_url} target="_blank" rel="noreferrer">
                    Open recording
                  </a>
                </section>
              )}

              {selectedCall.call_metadata && (
                <section className={styles.drawerSection}>
                  <h3>Metadata</h3>
                  <pre className={styles.metadata}>{JSON.stringify(selectedCall.call_metadata, null, 2)}</pre>
                </section>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
