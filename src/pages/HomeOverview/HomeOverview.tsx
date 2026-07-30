import { useEffect, useMemo, useState } from 'react';
import styles from './HomeOverview.module.css';
import {
  ArrowUpRight,
  BarChart3,
  Check,
  ClipboardCheck,
  FileText,
  RefreshCcw,
  Users,
} from 'lucide-react';
import { useStore } from '../../store/useStore';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import type { Variants } from 'framer-motion';
import type { ProjectWithStats, EvaluationStatus, SourcePlatform } from '../../types/database';
import { fetchDashboardEvaluations, type DashboardEvaluation } from '../../services/hiringProjects';

const containerVariants: Variants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.08 },
  },
};

const itemVariants: Variants = {
  hidden: { opacity: 0, y: 18 },
  show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 280, damping: 24 } },
};

const sourceColors: Record<SourcePlatform | 'Unknown', string> = {
  LinkedIn: '#2563eb',
  Naukri: '#7c3aed',
  Indeed: '#e05260',
  Website: '#0ea5e9',
  Email: '#64748b',
  Manual: '#10b981',
  Unknown: '#94a3b8',
};

const statusOrder: EvaluationStatus[] = ['New', 'Under Review', 'Screened', 'Shortlisted', 'Rejected'];

function percent(value: number, total: number) {
  return total > 0 ? Math.round((value / total) * 100) : 0;
}

function eventDate(evaluation: DashboardEvaluation) {
  return new Date(evaluation.applied_at || evaluation.created_at || evaluation.updated_at || 0);
}

function relativeTime(date: Date) {
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.max(0, Math.floor(diffMs / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function candidateName(evaluation: DashboardEvaluation) {
  return (
    evaluation.candidate?.full_name ||
    evaluation.parsed_name ||
    evaluation.parsed_email ||
    (evaluation.candidate_id ? `Candidate ${evaluation.candidate_id.slice(0, 8)}` : 'Candidate')
  );
}

function projectMeta(project: ProjectWithStats) {
  return `${project.department ?? 'Hiring'} - ${project.location ?? 'Flexible'}`;
}

function buildWeeklyTrend(evaluations: DashboardEvaluation[]) {
  const today = new Date();
  const weekStarts = Array.from({ length: 5 }, (_, index) => {
    const start = new Date(today);
    start.setDate(today.getDate() - (4 - index) * 7);
    start.setHours(0, 0, 0, 0);
    return start;
  });

  return weekStarts.map((start, index) => {
    const end = new Date(start);
    end.setDate(start.getDate() + 7);
    const count = evaluations.filter((evaluation) => {
      const date = eventDate(evaluation);
      return date >= start && (index === weekStarts.length - 1 ? date <= today : date < end);
    }).length;

    return {
      label: start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      count,
    };
  });
}

export default function HomeOverview() {
  const { projects, projectsLoading, projectsError, loadProjects, user } = useStore();
  const navigate = useNavigate();
  const [evaluations, setEvaluations] = useState<DashboardEvaluation[]>([]);
  const [evaluationsLoading, setEvaluationsLoading] = useState(false);
  const [evaluationsError, setEvaluationsError] = useState<string | null>(null);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    let cancelled = false;

    async function loadOverviewEvaluations() {
      setEvaluationsLoading(true);
      setEvaluationsError(null);
      try {
        const data = await fetchDashboardEvaluations();
        if (!cancelled) setEvaluations(data);
      } catch (error) {
        if (!cancelled) {
          setEvaluationsError(error instanceof Error ? error.message : 'Failed to load dashboard evaluations');
        }
      } finally {
        if (!cancelled) setEvaluationsLoading(false);
      }
    }

    loadOverviewEvaluations();
    return () => {
      cancelled = true;
    };
  }, []);

  const firstName = (
    user?.user_metadata?.full_name ??
    user?.user_metadata?.name ??
    user?.email?.split('@')[0] ??
    'there'
  ).split(' ')[0];

  const totalCandidates = projects.reduce((sum, project) => sum + project.total_candidates, 0);
  const totalShortlisted = projects.reduce((sum, project) => sum + project.shortlisted, 0);
  const totalScreened = projects.reduce((sum, project) => sum + project.screened, 0);
  const totalRejected = projects.reduce((sum, project) => sum + project.rejected, 0);
  const activeProjects = projects.filter((project) => project.status === 'Active').length;
  const pendingReview = Math.max(0, totalCandidates - totalScreened - totalRejected);
  const loading = projectsLoading || evaluationsLoading;

  const activeProjectCards = projects
    .filter((project) => project.status === 'Active')
    .slice(0, 4);

  const summaryPills = [
    { label: 'Active jobs', value: activeProjects, pct: percent(activeProjects, projects.length) },
    { label: 'Screened', value: totalScreened, pct: percent(totalScreened, totalCandidates) },
    { label: 'Shortlisted', value: totalShortlisted, pct: percent(totalShortlisted, totalCandidates) },
    { label: 'Rejected', value: totalRejected, pct: percent(totalRejected, totalCandidates) },
  ];

  const headlineStats = [
    { label: 'Applicants', value: totalCandidates.toLocaleString(), icon: <Users size={18} /> },
    { label: 'Shortlisted', value: totalShortlisted.toLocaleString(), icon: <Check size={18} /> },
    { label: 'Pending review', value: pendingReview.toLocaleString(), icon: <ClipboardCheck size={18} /> },
  ];

  const statusCounts = useMemo(() => {
    const counts = new Map<EvaluationStatus, number>();
    for (const status of statusOrder) counts.set(status, 0);

    for (const evaluation of evaluations) {
      counts.set(evaluation.status, (counts.get(evaluation.status) ?? 0) + 1);
    }

    return counts;
  }, [evaluations]);

  const funnelStages = [
    { label: 'Applied', count: totalCandidates, percent: 100, tone: 'strong' },
    ...statusOrder.map((status) => {
      const count = status === 'Shortlisted' ? totalShortlisted : statusCounts.get(status) ?? 0;
      return {
        label: status,
        count,
        percent: percent(count, totalCandidates),
        tone: status === 'Shortlisted' ? 'mid' : 'soft',
      };
    }),
  ];

  const sourceMix = useMemo(() => {
    const counts = new Map<string, number>();
    for (const evaluation of evaluations) {
      const source = evaluation.source_platform ?? 'Unknown';
      counts.set(source, (counts.get(source) ?? 0) + 1);
    }

    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([label, count]) => ({
        label,
        count,
        percent: percent(count, evaluations.length),
        color: sourceColors[(label as SourcePlatform | 'Unknown') in sourceColors ? label as SourcePlatform | 'Unknown' : 'Unknown'],
      }));
  }, [evaluations]);

  const weeklyTrend = useMemo(() => buildWeeklyTrend(evaluations), [evaluations]);
  const maxTrend = Math.max(...weeklyTrend.map((week) => week.count), 1);

  const recentActivity = evaluations
    .slice()
    .sort((a, b) => eventDate(b).getTime() - eventDate(a).getTime())
    .slice(0, 4)
    .map((evaluation) => ({
      id: evaluation.id,
      title: `${candidateName(evaluation)} - ${evaluation.status}`,
      project: evaluation.hiring_project?.title ?? 'Unassigned project',
      meta: relativeTime(eventDate(evaluation)),
    }));

  const rankedCandidates = evaluations
    .filter((evaluation) => typeof evaluation.total_score === 'number')
    .slice()
    .sort((a, b) => b.total_score - a.total_score)
    .slice(0, 4)
    .map((evaluation) => ({
      id: evaluation.id,
      name: candidateName(evaluation),
      role: evaluation.hiring_project?.title ?? 'Unassigned project',
      score: Math.round(evaluation.total_score),
      shortlisted: evaluation.shortlisted,
    }));

  return (
    <div className={styles.container}>
      <motion.div
        className={styles.welcomeBanner}
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
      >
        <div className={styles.welcomeIntro}>
          <h1 className={styles.welcomeTitle}>
            Welcome back, <span className={styles.welcomeName}>{firstName}</span>
          </h1>
        </div>

        <div className={styles.topPills} aria-label="Recruitment summary">
          {summaryPills.map((pill) => (
            <div className={styles.topPill} key={pill.label}>
              <span>{pill.label}</span>
              <div className={styles.pillTrack}>
                <div style={{ width: `${Math.min(pill.pct, 100)}%` }} />
              </div>
              <strong>{pill.value}</strong>
            </div>
          ))}
        </div>

        <div className={styles.kpiBannerStats}>
          {headlineStats.map((stat) => (
            <div className={styles.kpiBannerStat} key={stat.label}>
              <div className={styles.kpiBannerIcon}>{stat.icon}</div>
              <span className={styles.kpiBannerNum}>{stat.value}</span>
              <span className={styles.kpiBannerLabel}>{stat.label}</span>
            </div>
          ))}
        </div>
      </motion.div>

      {loading ? (
        <div className={styles.loadingState}>
          <RefreshCcw size={32} className={styles.spinner} />
          <p>Loading dashboard data...</p>
        </div>
      ) : (
        <>
          {(projectsError || evaluationsError) && (
            <div className={styles.errorState}>
              {projectsError ?? evaluationsError}
            </div>
          )}

          <motion.div
            className={styles.overviewGrid}
            variants={containerVariants}
            initial="hidden"
            animate="show"
          >
            <motion.section variants={itemVariants} className={styles.snapshotCard}>
              <div className={styles.sectionHeader}>
                <div className={styles.headerTitleRow}>
                  <span className={styles.iconTileDark}><BarChart3 size={18} /></span>
                  <div>
                    <h2>Recruitment snapshot</h2>
                    <p>Live project and CV evaluation totals</p>
                  </div>
                </div>
              </div>

              <div className={styles.snapshotMetrics}>
                <div>
                  <strong>{projects.length}</strong>
                  <span>Total projects</span>
                </div>
                <div>
                  <strong>{activeProjects}</strong>
                  <span>Active projects</span>
                </div>
                <div>
                  <strong>{percent(totalShortlisted, totalCandidates)}%</strong>
                  <span>Shortlist rate</span>
                </div>
                <div>
                  <strong>{percent(totalScreened, totalCandidates)}%</strong>
                  <span>Screened rate</span>
                </div>
              </div>

              <div className={styles.snapshotNote}>
                {totalCandidates > 0
                  ? `${pendingReview} of ${totalCandidates} applications are pending review.`
                  : 'No applications have been added to the dashboard yet.'}
              </div>
            </motion.section>

            <motion.section variants={itemVariants} className={styles.funnelCard}>
              <div className={styles.sectionHeader}>
                <div>
                  <h2>Recruitment funnel</h2>
                  <p>CV evaluation statuses across all roles</p>
                </div>
                <button type="button" className={styles.iconButton} aria-label="Open hiring projects" onClick={() => navigate('/dashboard')}>
                  <ArrowUpRight size={20} />
                </button>
              </div>
              <div className={styles.funnelList}>
                {funnelStages.map((stage) => (
                  <div className={styles.funnelStage} key={stage.label}>
                    <div className={styles.funnelTop}>
                      <strong>{stage.label}</strong>
                      <span>
                        <b>{stage.count.toLocaleString()}</b>
                        <small>({stage.percent}%)</small>
                      </span>
                    </div>
                    <div className={styles.funnelTrack}>
                      <div className={styles[`funnelFill${stage.tone}`]} style={{ width: `${Math.max(stage.count > 0 ? 6 : 0, Math.min(stage.percent, 100))}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </motion.section>

            <motion.section variants={itemVariants} className={styles.activityCard}>
              <div className={styles.sectionHeader}>
                <h2>Recent activity</h2>
              </div>
              {recentActivity.length === 0 ? (
                <div className={styles.emptyStateCompact}>No CV evaluation activity yet.</div>
              ) : (
                <div className={styles.activityList}>
                  {recentActivity.map((activity) => (
                    <div className={styles.activityItem} key={activity.id}>
                      <span className={styles.activityIcon}><FileText size={15} /></span>
                      <div>
                        <strong>{activity.title}</strong>
                        <small>{activity.project} - {activity.meta}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.section>
          </motion.div>

          <motion.div
            className={styles.insightGrid}
            variants={containerVariants}
            initial="hidden"
            animate="show"
          >
            <motion.section variants={itemVariants} className={styles.sourcesCard}>
              <div className={styles.sectionHeader}>
                <div>
                  <h2>Application sources</h2>
                  <p>Grouped by CV evaluation source</p>
                </div>
              </div>
              {sourceMix.length === 0 ? (
                <div className={styles.emptyStateCompact}>No source data available.</div>
              ) : (
                <div className={styles.sourcesList}>
                  {sourceMix.map((source) => (
                    <div className={styles.sourceItem} key={source.label}>
                      <div className={styles.sourceTop}>
                        <span><i style={{ backgroundColor: source.color }} />{source.label}</span>
                        <strong>{source.count} ({source.percent}%)</strong>
                      </div>
                      <div className={styles.sourceTrack}>
                        <div style={{ width: `${source.percent}%`, backgroundColor: source.color }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.section>

            <motion.section variants={itemVariants} className={styles.trendCard}>
              <div className={styles.sectionHeader}>
                <div>
                  <h2>Weekly trend</h2>
                  <p>Applications by applied date</p>
                </div>
              </div>
              <div className={styles.trendChart} aria-label="Weekly application trend">
                {weeklyTrend.map((week, index) => (
                  <div className={styles.trendColumn} key={`${week.label}-${index}`}>
                    <div className={styles.trendBarWrap}>
                      <div
                        className={`${styles.trendBar} ${index === weeklyTrend.length - 1 ? styles.trendBarCurrent : ''}`}
                        style={{ height: `${week.count === 0 ? 0 : Math.max(18, (week.count / maxTrend) * 116)}px` }}
                      />
                    </div>
                    <strong>{week.count}</strong>
                    <span>{week.label}</span>
                  </div>
                ))}
              </div>
            </motion.section>

            <motion.section variants={itemVariants} className={styles.rankingCard}>
              <div className={styles.rankingHeader}>
                <div>
                  <h2>Top candidate scores</h2>
                  <p>Highest CV evaluation scores</p>
                </div>
                <strong>{rankedCandidates.length}</strong>
              </div>
              {rankedCandidates.length === 0 ? (
                <div className={styles.emptyDark}>No scored candidates yet.</div>
              ) : (
                <div className={styles.rankingList}>
                  {rankedCandidates.map((candidate) => (
                    <div className={styles.rankingCandidate} key={candidate.id}>
                      <span className={`${styles.checkCircle} ${candidate.shortlisted ? styles.checkCircleActive : ''}`}>
                        {candidate.shortlisted && <Check size={16} />}
                      </span>
                      <div>
                        <strong>{candidate.name}</strong>
                        <small>{candidate.role}</small>
                      </div>
                      <em>{candidate.score}%</em>
                    </div>
                  ))}
                </div>
              )}
            </motion.section>
          </motion.div>

          <motion.section
            className={styles.projectsPanel}
            variants={itemVariants}
            initial="hidden"
            animate="show"
          >
            <div className={styles.projectsHeader}>
              <div>
                <h2>Active recruitment projects</h2>
                <p>Candidate counts per active opening</p>
              </div>
              <button className={styles.viewAllButton} onClick={() => navigate('/dashboard')}>
                View all projects <ArrowUpRight size={16} />
              </button>
            </div>
            {activeProjectCards.length === 0 ? (
              <div className={styles.emptyState}>No active projects found.</div>
            ) : (
              <div className={styles.projectCards}>
                {activeProjectCards.map((project) => (
                  <button
                    type="button"
                    key={project.id}
                    className={styles.projectCard}
                    onClick={() => navigate(`/project/${project.id}`)}
                  >
                    <span className={styles.projectCardTitle}>{project.title}</span>
                    <span className={styles.projectCardMeta}>{projectMeta(project)}</span>
                    <span className={styles.projectCardRule} />
                    <span className={styles.projectCardStats}>
                      <span>
                        <strong>{project.total_candidates}</strong>
                        <small>Applied</small>
                      </span>
                      <span>
                        <strong>{project.shortlisted}</strong>
                        <small>Shortlisted</small>
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </motion.section>
        </>
      )}
    </div>
  );
}
