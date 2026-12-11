class ReportController {
  constructor({ createReportOperation }) {
    this.createReportOperation = createReportOperation;
  }

  async create(req, res) {
    res.status(201).json(await this.createReportOperation.execute(req.body, req.user.user_id));
  }
}

module.exports = ReportController;
