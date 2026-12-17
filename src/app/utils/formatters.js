const { DEFAULT_DURATION_MIN, monthKey } = require('./time');
const { cardFor } = require('./cards');
const R = require('./rules');

function isEventPast(event, now = new Date()) {
  const start = new Date(event.dateTime).getTime();
  const durationMs = (event.duration || DEFAULT_DURATION_MIN) * 60 * 1000;
  return start + durationMs < now.getTime();
}

const iso = d => (d ? new Date(d).toISOString() : null);

/**
 * Formata um participante do elenco para quem está vendo.
 * - Pagamento e confirmação são privados: só o organizador e a própria pessoa veem.
 * - Falta marcada é vista pelo organizador e por quem estava no elenco (que pode confirmar presença).
 */
function formatParticipant(p, { viewerId, isOrganizer, viewerInRoster }) {
  const self = !!viewerId && p.userId === viewerId;
  const out = {
    userId: p.userId,
    userName: p.userName,
    avatarUrl: p.avatarUrl || null,
    joinedAt: p.joinedAt,
    promotedAt: iso(p.promotedAt),
  };
  if (isOrganizer || self) {
    out.confirmedAt = iso(p.confirmedAt);
    out.paidAt = iso(p.paidAt);
    out.paymentDisputedAt = iso(p.paymentDisputedAt);
    // quem chamou apertou "Cobrar" (o jogador vê o aviso na página do jogo)
    out.paymentRequestedAt = iso(p.paymentRequestedAt);
  }
  if (isOrganizer || viewerInRoster) {
    const confirmations = p.absenceConfirmations || [];
    out.absentAt = iso(p.absentAt);
    out.absenceDisputedAt = iso(p.absenceDisputedAt);
    out.absenceVoidedAt = iso(p.absenceVoidedAt);
    out.absenceConfirmationCount = confirmations.length;
    out.absenceConfirmedByMe = !!viewerId && confirmations.includes(viewerId);
  }
  return out;
}

function formatEvent(event, { viewerId } = {}) {
  if (!event) return null;
  const roster = event.participants || [];
  const isOrganizer = !!viewerId && viewerId === event.creatorId;
  const viewerInRoster = !!viewerId && roster.some(p => p.userId === viewerId);
  const ctx = { viewerId, isOrganizer, viewerInRoster };

  return {
    id: event.event_id,
    sport: event.sport,
    customSport: event.sport === 'other' ? (event.customSport || '') : '',
    totalPlayers: event.totalPlayers,
    minPlayers: event.minPlayers || null,
    minDeadlineHours: event.minPlayers ? (event.minDeadlineHours || 3) : null,
    duration: event.duration,
    clubName: event.clubName,
    location: event.location,
    city: event.city,
    dateTime: event.dateTime,
    pricePerPerson: event.pricePerPerson,
    paymentDeadline: iso(event.paymentDeadline),
    paymentNote: event.paymentNote || '',
    preFilledPlayers: event.preFilledPlayers || 0,
    skillLevel: event.skillLevel || '',
    creatorId: event.creatorId,
    creatorName: event.creatorName,
    status: event.status,
    cancelReason: event.cancelReason || null,
    cancelledAt: iso(event.cancelledAt),
    autoCancelled: !!event.autoCancelled,
    isPast: isEventPast(event),
    participants: roster.map(p => formatParticipant(p, ctx)),
    waitlist: (event.waitlist || []).map(w => ({
      userId: w.userId,
      userName: w.userName,
      avatarUrl: w.avatarUrl || null,
      joinedAt: w.joinedAt,
    })),
    kickedUsers: event.kickedUsers || [],
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
  };
}

/** Presença em %: só aparece depois de alguns jogos encerrados, para não julgar com pouco dado. */
function attendanceOf(user) {
  const attended = user.gamesAttended || 0;
  const noShows = user.noShows || 0;
  const total = attended + noShows;
  return {
    attended,
    noShows,
    total,
    rate: total >= R.MIN_GAMES_FOR_ATTENDANCE ? Math.round((attended / total) * 100) : null,
  };
}

/**
 * Formata o usuário para resposta da API.
 * `isSelf` inclui o que só a própria pessoa vê: email, pontos, suspensão e avisos.
 */
function formatUser(user, { includeEmail = false, isSelf = includeEmail } = {}) {
  if (!user) return null;
  const ratingCount = user.ratingCount || 0;
  const points = Math.max(user.penaltyPoints || 0, 0);
  const suspended = user.suspendedUntil && new Date(user.suspendedUntil) > new Date();
  return {
    id: user.user_id,
    name: user.name,
    ...(includeEmail ? { email: user.email } : {}),
    city: user.city || null,
    avatarUrl: user.avatarUrl || null,
    // a média só aparece com volume suficiente: uma pessoa sozinha não define ninguém
    averageRating: ratingCount >= R.MIN_RATINGS_TO_SHOW ? user.averageRating : null,
    ratingCount,
    gamesCreated: user.gamesCreated,
    gamesParticipated: user.gamesParticipated,
    lastMinuteCancellations: user.lastMinuteCancellations,
    attendance: attendanceOf(user),
    card: cardFor(points),
    suspended: !!suspended,
    createdAt: user.createdAt,
    ...(isSelf ? {
      penaltyPoints: points,
      suspendedUntil: suspended ? iso(user.suspendedUntil) : null,
      guidelinesAccepted: !!user.guidelinesAcceptedAt,
      wildcardAvailable: user.wildcardMonth !== monthKey(),
      lowRatingWarning: !!user.lowRatingWarnedAt,
      whatsapp: user.whatsapp || null,
    } : {}),
  };
}

function formatFeedback(f) {
  return {
    id: f.feedback_id,
    fromUserId: f.fromUserId,
    fromUserName: f.fromUserName,
    toUserId: f.toUserId,
    eventId: f.eventId,
    rating: f.rating,
    tags: f.tags || [],
    comment: f.comment || '',
    createdAt: f.createdAt,
  };
}

function formatPenalty(p, event) {
  return {
    id: p.penalty_id,
    type: p.type,
    points: p.points,
    reason: p.reason,
    eventId: p.eventId || null,
    eventName: event ? event.clubName : null,
    eventDate: event ? event.dateTime : null,
    createdAt: p.createdAt,
    voidedAt: iso(p.voidedAt),
    voidReason: p.voidReason || null,
  };
}

module.exports = { formatEvent, formatUser, formatFeedback, formatPenalty, attendanceOf, isEventPast };
