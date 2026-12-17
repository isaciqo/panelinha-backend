/**
 * Avisos por email. Nunca derrubam a operação que os disparou: falha só vai pro log.
 */
class NotificationService {
  constructor({ userRepository, emailService }) {
    this.userRepository = userRepository;
    this.emailService = emailService;
  }

  _url(path) {
    const base = (process.env.FRONTEND_URL || 'http://localhost:8080').replace(/\/$/, '');
    return path ? `${base}${path}` : base;
  }

  /** Envia a mesma mensagem para cada usuário (busca os emails pelo id). */
  async notifyUsers(userIds, { subject, title, paragraphs = [], ctaLabel, ctaPath, secondaryCtaLabel, secondaryCtaUrl }) {
    const ids = [...new Set((userIds || []).filter(Boolean))];
    if (ids.length === 0) return;
    try {
      const users = await this.userRepository.findByIds(ids);
      await Promise.all(users.map(u =>
        this.emailService.sendNotification({
          to: u.email,
          name: u.name,
          subject,
          title,
          paragraphs,
          ctaLabel,
          ctaUrl: ctaPath ? this._url(ctaPath) : null,
          secondaryCtaLabel,
          secondaryCtaUrl,
        }).catch(err => console.error(`[Notification] Falha para ${u.user_id}:`, err.message)),
      ));
    } catch (err) {
      console.error('[Notification] Falha ao preparar avisos:', err.message);
    }
  }

  /** Mensagem para a equipe (SUPPORT_EMAIL). Sem email configurado, só registra no log. */
  async notifySupport(subject, lines) {
    try {
      if (!process.env.SUPPORT_EMAIL) {
        // Em produção o conteúdo (nomes, denúncias) não vai para o log; fica só no banco
        if (process.env.NODE_ENV === 'production') {
          console.error('[SUPORTE] Aviso para a equipe não enviado: SUPPORT_EMAIL ausente');
        } else {
          console.log(`[SUPORTE] ${subject} | ${lines.join(' | ')}`);
        }
        return;
      }
      await this.emailService.sendNotification({
        to: process.env.SUPPORT_EMAIL,
        name: 'equipe',
        subject: `[Panelinha] ${subject}`,
        title: subject,
        paragraphs: lines,
      });
    } catch (err) {
      console.error('[Notification] Falha ao avisar a equipe:', err.message);
    }
  }
}

module.exports = NotificationService;
