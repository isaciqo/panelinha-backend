class UserController {
  constructor({
    getUserOperation,
    listUsersOperation,
    updateProfileOperation,
    blockUserOperation,
    unblockUserOperation,
    listBlockedUsersOperation,
    changePasswordOperation,
    listUserEventsOperation,
    acceptGuidelinesOperation,
    listMyPenaltiesOperation,
    exportMyDataOperation,
    deleteAccountOperation,
  }) {
    this.exportMyDataOperation = exportMyDataOperation;
    this.deleteAccountOperation = deleteAccountOperation;
    this.acceptGuidelinesOperation = acceptGuidelinesOperation;
    this.listMyPenaltiesOperation = listMyPenaltiesOperation;
    this.getUserOperation = getUserOperation;
    this.listUsersOperation = listUsersOperation;
    this.updateProfileOperation = updateProfileOperation;
    this.blockUserOperation = blockUserOperation;
    this.unblockUserOperation = unblockUserOperation;
    this.listBlockedUsersOperation = listBlockedUsersOperation;
    this.changePasswordOperation = changePasswordOperation;
    this.listUserEventsOperation = listUserEventsOperation;
  }

  async getUser(req, res) {
    const result = await this.getUserOperation.execute(req.params.id, req.user.user_id);
    res.status(200).json(result);
  }

  async listUsers(req, res) {
    const result = await this.listUsersOperation.execute(req.query);
    res.status(200).json(result);
  }

  async listUserEvents(req, res) {
    const result = await this.listUserEventsOperation.execute(req.params.id, req.user.user_id);
    res.status(200).json(result);
  }

  async updateProfile(req, res) {
    const result = await this.updateProfileOperation.execute(req.user.user_id, req.body);
    res.status(200).json(result);
  }

  async listBlocks(req, res) {
    const result = await this.listBlockedUsersOperation.execute(req.user.user_id);
    res.status(200).json(result);
  }

  async blockUser(req, res) {
    await this.blockUserOperation.execute(req.user.user_id, req.params.id);
    res.status(204).send();
  }

  async unblockUser(req, res) {
    await this.unblockUserOperation.execute(req.user.user_id, req.params.id);
    res.status(204).send();
  }

  async changePassword(req, res) {
    const result = await this.changePasswordOperation.execute(req.user.user_id, req.body);
    res.status(200).json(result);
  }

  async acceptGuidelines(req, res) {
    res.status(200).json(await this.acceptGuidelinesOperation.execute(req.user.user_id));
  }

  async exportMyData(req, res) {
    const result = await this.exportMyDataOperation.execute(req.user.user_id);
    res.set('Content-Disposition', 'attachment; filename="panelinha-meus-dados.json"');
    res.status(200).json(result);
  }

  async deleteAccount(req, res) {
    await this.deleteAccountOperation.execute(req.user.user_id, req.body);
    res.status(204).send();
  }

  async listMyPenalties(req, res) {
    res.status(200).json(await this.listMyPenaltiesOperation.execute(req.user.user_id));
  }
}

module.exports = UserController;
