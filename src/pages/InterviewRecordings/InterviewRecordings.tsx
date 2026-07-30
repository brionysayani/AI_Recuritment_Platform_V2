import { useCallback, useEffect, useState, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Video,
  FileText,
  Download,
  Calendar,
  Clock,
  CheckCircle,
  AlertCircle,
  Loader2,
  X,
  Play,
  Search,
  ChevronRight,
} from 'lucide-react';
import styles from './InterviewRecordings.module.css';
import {
  fetchProjectInterviewRecordings,
  fetchAllInterviewRecordings,
  downloadTranscript,
  exportInterviewData,
  getInterviewRecordingCandidateName,
  getInterviewRecordingProjectTitle,
  getRecordingSignedUrl,
  type InterviewRecordingRow,
} from '../../services/interviewRecordings';

export default function InterviewRecordings() {
  const { projectId } = useParams<{ projectId?: string }>();

  const [recordings, setRecordings] = useState<InterviewRecordingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [recommendationFilter, setRecommendationFilter] = useState<string>('all');
  const [selectedRecording, setSelectedRecording] = useState<InterviewRecordingRow | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [showVideoPlayer, setShowVideoPlayer] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  const loadRecordings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = projectId
        ? await fetchProjectInterviewRecordings(projectId)
        : await fetchAllInterviewRecordings();
      setRecordings(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load interview recordings');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadRecordings();
  }, [loadRecordings]);

  const filteredRecordings = useMemo(() => {
    return recordings.filter((recording) => {
      const candidateName = getInterviewRecordingCandidateName(recording);
      const projectTitle = getInterviewRecordingProjectTitle(recording);
      const matchesSearch =
        !searchQuery ||
        candidateName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        projectTitle.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesStatus = statusFilter === 'all' || recording.status === statusFilter;

      const matchesRecommendation =
        recommendationFilter === 'all' || recording.recommendation === recommendationFilter;

      return matchesSearch && matchesStatus && matchesRecommendation;
    });
  }, [recordings, searchQuery, statusFilter, recommendationFilter]);

  const stats = useMemo(() => {
    const completed = recordings.filter((r) => r.status === 'Completed').length;
    const avgScore =
      completed > 0
        ? recordings
            .filter((r) => r.status === 'Completed')
            .reduce((sum, r) => sum + (r.overall_score || 0), 0) / completed
        : 0;
    const strongHires = recordings.filter((r) => r.recommendation === 'Strong Hire').length;
    const hires = recordings.filter((r) => r.recommendation === 'Hire').length;

    return {
      total: recordings.length,
      completed,
      avgScore: avgScore.toFixed(1),
      recommended: strongHires + hires,
    };
  }, [recordings]);

  function getStatusClass(status: string) {
    switch (status) {
      case 'Completed':
        return styles.statusCompleted;
      case 'Started':
        return styles.statusStarted;
      case 'Failed':
        return styles.statusFailed;
      default:
        return '';
    }
  }

  function getRecommendationClass(recommendation: string | null) {
    switch (recommendation) {
      case 'Strong Hire':
        return styles.recStrongHire;
      case 'Hire':
        return styles.recHire;
      case 'Maybe':
        return styles.recMaybe;
      case 'No Hire':
        return styles.recNoHire;
      default:
        return '';
    }
  }

  function formatDate(dateString: string) {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }

  function formatDuration(startedAt: string, completedAt: string | null) {
    if (!completedAt) return 'In progress';
    const start = new Date(startedAt).getTime();
    const end = new Date(completedAt).getTime();
    const minutes = Math.round((end - start) / 60000);
    return `${minutes} min`;
  }

  function getFactorEntries(recording: InterviewRecordingRow) {
    const factors = recording.analysis?.factorScores;
    if (!factors) return [];

    return [
      ['Relevance', factors.relevance],
      ['Experience', factors.experience],
      ['Behavioral', factors.behavioral],
      ['Evidence', factors.evidence],
      ['Consistency', factors.consistency],
      ['Motivation', factors.motivation],
      ['Risk', factors.risk],
    ] as const;
  }

  function handleViewTranscript(recording: InterviewRecordingRow) {
    setSelectedRecording(recording);
    setShowTranscript(true);
  }

  async function handleWatchRecording(recording: InterviewRecordingRow) {
    setSelectedRecording(recording);
    if (!recording.recording_url) return;
    setError(null);
    try {
      setVideoUrl(await getRecordingSignedUrl(recording.recording_url));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the recording.');
      return;
    }
    
    setShowVideoPlayer(true);
  }

  if (loading) {
    return (
      <div className={styles.container}>
        <div className={styles.loadingState}>
          <Loader2 size={48} className={styles.spinner} />
          <p>Loading interview recordings...</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.breadcrumbs}>
          <span>Dashboard</span>
          <ChevronRight size={14} />
          <span className={styles.breadcrumbActive}>Interviews</span>
        </div>

        <div className={styles.titleRow}>
          <div className={styles.titleWrap}>
            <h1>Interview workspace</h1>
            <span className={styles.countBadge}>{recordings.length}</span>
          </div>
        </div>
      </div>

      <div className={styles.workspaceSwitch} aria-label="Interview workspace sections">
        <Link to="/ai-interviewer" className={styles.workspaceLink}>
          AI interviews
        </Link>
        <Link to="/interview-recordings" className={`${styles.workspaceLink} ${styles.workspaceLinkActive}`}>
          Recordings & transcripts
        </Link>
        <Link to="/interview-sets" className={styles.workspaceLink}>
          Interview sets
        </Link>
      </div>

      {error && (
        <div className={styles.errorState}>
          <AlertCircle size={20} />
          {error}
        </div>
      )}

      <div className={styles.statsGrid}>
        <div className={styles.statCard}>
          <div className={styles.statLabel}>Total Interviews</div>
          <div className={styles.statValue}>{stats.total}</div>
        </div>
        <div className={styles.statCard}>
          <div className={styles.statLabel}>Completed</div>
          <div className={styles.statValue}>{stats.completed}</div>
        </div>
        <div className={styles.statCard}>
          <div className={styles.statLabel}>Average Score</div>
          <div className={styles.statValue}>{stats.avgScore}</div>
        </div>
        <div className={styles.statCard}>
          <div className={styles.statLabel}>Recommended</div>
          <div className={styles.statValue}>{stats.recommended}</div>
        </div>
      </div>

      <div className={styles.filters}>
        <div className={styles.searchWrap}>
          <Search
            size={18}
            className={styles.searchIcon}
          />
          <input
            type="text"
            placeholder="Search by candidate or project..."
            className={styles.searchBox}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <select
          className={styles.filterSelect}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">All Status</option>
          <option value="Completed">Completed</option>
          <option value="Started">Started</option>
          <option value="Failed">Failed</option>
        </select>

        <select
          className={styles.filterSelect}
          value={recommendationFilter}
          onChange={(e) => setRecommendationFilter(e.target.value)}
        >
          <option value="all">All Recommendations</option>
          <option value="Strong Hire">Strong Hire</option>
          <option value="Hire">Hire</option>
          <option value="Maybe">Maybe</option>
          <option value="No Hire">No Hire</option>
        </select>
      </div>

      {filteredRecordings.length === 0 ? (
        <div className={styles.emptyState}>
          <Video size={64} />
          <h3>No interview recordings found</h3>
          <p>
            {searchQuery || statusFilter !== 'all' || recommendationFilter !== 'all'
              ? 'Try adjusting your filters'
              : 'Interview recordings will appear here once candidates complete their AI interviews'}
          </p>
          {recordings.length === 0 && (
            <div className={styles.emptyNote}>
              <p>
                <strong>Note:</strong> Video recordings are automatically captured during AI interviews. 
                Ensure candidates grant camera and microphone permissions for recordings to be saved.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className={styles.recordingsList}>
          {filteredRecordings.map((recording) => (
            <div key={recording.id} className={styles.recordingCard}>
              <div className={styles.recordingHeader}>
                <div className={styles.candidateInfo}>
                  <div className={styles.candidateName}>
                    {getInterviewRecordingCandidateName(recording)}
                  </div>
                  <div className={styles.projectTitle}>
                    {getInterviewRecordingProjectTitle(recording)}
                  </div>
                  <div className={styles.recordingMeta}>
                    <span className={styles.metaItem}>
                      <Calendar size={14} />
                      {formatDate(recording.started_at)}
                    </span>
                    <span className={styles.metaItem}>
                      <Clock size={14} />
                      {formatDuration(recording.started_at, recording.completed_at)}
                    </span>
                    {recording.recording_url && (
                      <span className={styles.metaItem}>
                        <Video size={14} />
                        Recording Available
                      </span>
                    )}
                  </div>
                </div>
                <div className={styles.recordingStatusStack}>
                  <span className={`${styles.statusBadge} ${getStatusClass(recording.status)}`}>
                    {recording.status}
                  </span>
                  {recording.recording_url && (
                    <span className={styles.recordingBadge}>
                      <Video size={14} />
                      Video Available
                    </span>
                  )}
                </div>
              </div>

              {recording.status === 'Completed' && recording.analysis && (
                <>
                  <div className={styles.scoreSection}>
                    <div className={styles.scoreItem}>
                      <div className={styles.scoreLabel}>Overall Score</div>
                      <div className={styles.scoreValue}>{recording.overall_score || 0}</div>
                    </div>
                    <div className={styles.scoreItem}>
                      <div className={styles.scoreLabel}>Communication</div>
                      <div className={styles.scoreValue}>
                        {recording.analysis.communicationScore || 0}
                      </div>
                    </div>
                    <div className={styles.scoreItem}>
                      <div className={styles.scoreLabel}>Role Fit</div>
                      <div className={styles.scoreValue}>
                        {recording.analysis.roleFitScore || 0}
                      </div>
                    </div>
                    <div className={styles.scoreItem}>
                      <div className={styles.scoreLabel}>Technical</div>
                      <div className={styles.scoreValue}>
                        {recording.analysis.technicalScore || 0}
                      </div>
                    </div>
                    <div className={styles.scoreItem}>
                      <div className={styles.scoreLabel}>Recommendation</div>
                      <div
                        className={`${styles.recommendationBadge} ${getRecommendationClass(recording.recommendation)}`}
                      >
                        {recording.recommendation || 'N/A'}
                      </div>
                    </div>
                  </div>

                  <div className={styles.analysisSection}>
                    <div className={styles.analysisSummary}>
                      {recording.analysis.summary || 'No summary available'}
                    </div>

                    {recording.analysis.factorScores && (
                      <div className={styles.factorGrid}>
                        {getFactorEntries(recording).map(([label, value]) => (
                          <div key={label} className={styles.factorItem}>
                            <span>{label}</span>
                            <strong>{Math.round(value || 0)}</strong>
                          </div>
                        ))}
                      </div>
                    )}

                    {(recording.analysis.roleAlignment || recording.analysis.decisionRationale) && (
                      <div className={styles.rationaleBox}>
                        {recording.analysis.roleAlignment && <p>{recording.analysis.roleAlignment}</p>}
                        {recording.analysis.decisionRationale && <p>{recording.analysis.decisionRationale}</p>}
                      </div>
                    )}

                    {(recording.analysis.strengths?.length > 0 ||
                      recording.analysis.concerns?.length > 0 ||
                      (recording.analysis.riskFlags?.length ?? 0) > 0) && (
                      <div className={styles.strengthsConcerns}>
                        {recording.analysis.strengths?.length > 0 && (
                          <div className={styles.strengthsBox}>
                            <div className={styles.boxTitle}>
                              <CheckCircle size={16} />
                              Strengths
                            </div>
                            <ul className={styles.itemList}>
                              {recording.analysis.strengths.map((strength, idx) => (
                                <li key={idx}>{strength}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {recording.analysis.concerns?.length > 0 && (
                          <div className={styles.concernsBox}>
                            <div className={styles.boxTitle}>
                              <AlertCircle size={16} />
                              Concerns
                            </div>
                            <ul className={styles.itemList}>
                              {recording.analysis.concerns.map((concern, idx) => (
                                <li key={idx}>{concern}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {(recording.analysis.riskFlags?.length ?? 0) > 0 && (
                          <div className={styles.concernsBox}>
                            <div className={styles.boxTitle}>
                              <AlertCircle size={16} />
                              Risk Flags
                            </div>
                            <ul className={styles.itemList}>
                              {recording.analysis.riskFlags?.map((risk, idx) => (
                                <li key={idx}>{risk}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}

              <div className={styles.actions}>
                {recording.recording_url ? (
                  <button
                    className={`${styles.actionBtn} ${styles.primary}`}
                    onClick={() => handleWatchRecording(recording)}
                  >
                    <Play size={16} />
                    Watch Recording
                  </button>
                ) : recording.status === 'Completed' ? (
                  <div className={styles.unavailableNotice}>
                    <AlertCircle size={16} />
                    Recording not available
                  </div>
                ) : null}

                {recording.transcript && (
                  <button
                    className={styles.actionBtn}
                    onClick={() => handleViewTranscript(recording)}
                  >
                    <FileText size={16} />
                    View Transcript
                  </button>
                )}

                {recording.transcript && (
                  <button
                    className={styles.actionBtn}
                    onClick={() => downloadTranscript(recording)}
                  >
                    <Download size={16} />
                    Download Transcript
                  </button>
                )}

                <button
                  className={styles.actionBtn}
                  onClick={() => exportInterviewData(recording)}
                >
                  <Download size={16} />
                  Export Data
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {showTranscript && selectedRecording && (
        <div className={styles.transcriptModal} onClick={() => setShowTranscript(false)}>
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="transcript-title">
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle} id="transcript-title">
                Interview Transcript - {selectedRecording.candidate?.full_name}
              </h2>
              <button className={styles.closeBtn} onClick={() => setShowTranscript(false)} aria-label="Close transcript">
                <X size={24} />
              </button>
            </div>
            <div className={styles.modalBody}>
              <div className={styles.transcriptContent}>
                {selectedRecording.transcript || 'No transcript available'}
              </div>
            </div>
          </div>
        </div>
      )}

      {showVideoPlayer && selectedRecording && videoUrl && (
        <div className={styles.transcriptModal} onClick={() => setShowVideoPlayer(false)}>
          <div className={styles.modalContent} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="recording-title">
            <div className={styles.modalHeader}>
              <h2 className={styles.modalTitle} id="recording-title">
                Interview Recording - {selectedRecording.candidate?.full_name}
              </h2>
              <button className={styles.closeBtn} onClick={() => setShowVideoPlayer(false)} aria-label="Close recording">
                <X size={24} />
              </button>
            </div>
            <div className={styles.modalBody}>
              <video
                className={styles.videoPlayer}
                controls
                autoPlay
                controlsList="nodownload"
              >
                <source src={videoUrl} type="video/webm" />
                <source src={videoUrl} type="video/mp4" />
                Your browser does not support the video tag.
              </video>
              <div className={styles.videoMeta}>
                <p><strong>Candidate:</strong> {selectedRecording.candidate?.full_name}</p>
                <p><strong>Project:</strong> {selectedRecording.hiring_project?.title}</p>
                <p><strong>Date:</strong> {formatDate(selectedRecording.started_at)}</p>
                <p><strong>Duration:</strong> {formatDuration(selectedRecording.started_at, selectedRecording.completed_at)}</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
