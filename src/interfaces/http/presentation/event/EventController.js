class EventController {
  constructor({
    createEventOperation,
    listEventsOperation,
    getEventOperation,
    updateEventOperation,
    confirmEventOperation,
    cancelEventOperation,
    joinEventOperation,
    leaveEventOperation,
    kickParticipantOperation,
    joinWaitlistOperation,
    leaveWaitlistOperation,
    confirmAttendanceOperation,
    markAbsenceOperation,
    disputeAbsenceOperation,
    vouchPresenceOperation,
    setPaymentOperation,
    disputePaymentOperation,
    requestPaymentOperation,
    transferEventOperation,
  }) {
    this.requestPaymentOperation = requestPaymentOperation;
    this.joinWaitlistOperation = joinWaitlistOperation;
    this.leaveWaitlistOperation = leaveWaitlistOperation;
    this.confirmAttendanceOperation = confirmAttendanceOperation;
    this.markAbsenceOperation = markAbsenceOperation;
    this.disputeAbsenceOperation = disputeAbsenceOperation;
    this.vouchPresenceOperation = vouchPresenceOperation;
    this.setPaymentOperation = setPaymentOperation;
    this.disputePaymentOperation = disputePaymentOperation;
    this.transferEventOperation = transferEventOperation;
    this.createEventOperation = createEventOperation;
    this.listEventsOperation = listEventsOperation;
    this.getEventOperation = getEventOperation;
    this.updateEventOperation = updateEventOperation;
    this.confirmEventOperation = confirmEventOperation;
    this.cancelEventOperation = cancelEventOperation;
    this.joinEventOperation = joinEventOperation;
    this.leaveEventOperation = leaveEventOperation;
    this.kickParticipantOperation = kickParticipantOperation;
  }

  async createEvent(req, res) {
    const result = await this.createEventOperation.execute(req.body, req.user.user_id);
    res.status(201).json(result);
  }

  async listEvents(req, res) {
    const result = await this.listEventsOperation.execute(req.query, req.user.user_id);
    res.status(200).json(result);
  }

  async getEvent(req, res) {
    const result = await this.getEventOperation.execute(req.params.id, req.user.user_id);
    res.status(200).json(result);
  }

  async updateEvent(req, res) {
    const result = await this.updateEventOperation.execute(req.params.id, req.body, req.user.user_id);
    res.status(200).json(result);
  }

  async confirmEvent(req, res) {
    const result = await this.confirmEventOperation.execute(req.params.id, req.user.user_id);
    res.status(200).json(result);
  }

  async cancelEvent(req, res) {
    const result = await this.cancelEventOperation.execute(req.params.id, req.user.user_id, req.body || {});
    res.status(200).json(result);
  }

  async joinEvent(req, res) {
    const result = await this.joinEventOperation.execute(req.params.id, req.user.user_id);
    res.status(200).json(result);
  }

  async leaveEvent(req, res) {
    const result = await this.leaveEventOperation.execute(req.params.id, req.user.user_id);
    res.status(200).json(result);
  }

  async kickParticipant(req, res) {
    const result = await this.kickParticipantOperation.execute(req.params.id, req.body, req.user.user_id);
    res.status(200).json(result);
  }

  async joinWaitlist(req, res) {
    res.status(200).json(await this.joinWaitlistOperation.execute(req.params.id, req.user.user_id));
  }

  async leaveWaitlist(req, res) {
    res.status(200).json(await this.leaveWaitlistOperation.execute(req.params.id, req.user.user_id));
  }

  async confirmAttendance(req, res) {
    res.status(200).json(await this.confirmAttendanceOperation.execute(req.params.id, req.user.user_id));
  }

  async markAbsence(req, res) {
    res.status(200).json(await this.markAbsenceOperation.execute(req.params.id, req.body, req.user.user_id));
  }

  async disputeAbsence(req, res) {
    res.status(200).json(await this.disputeAbsenceOperation.execute(req.params.id, req.user.user_id));
  }

  async vouchPresence(req, res) {
    res.status(200).json(await this.vouchPresenceOperation.execute(req.params.id, req.params.userId, req.user.user_id));
  }

  async setPayment(req, res) {
    res.status(200).json(await this.setPaymentOperation.execute(req.params.id, req.body, req.user.user_id));
  }

  async requestPayment(req, res) {
    res.status(200).json(await this.requestPaymentOperation.execute(req.params.id, req.params.userId, req.user.user_id));
  }

  async disputePayment(req, res) {
    res.status(200).json(await this.disputePaymentOperation.execute(req.params.id, req.body || {}, req.user.user_id));
  }

  async transferEvent(req, res) {
    res.status(200).json(await this.transferEventOperation.execute(req.params.id, req.body, req.user.user_id));
  }
}

module.exports = EventController;
