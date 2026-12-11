const Report = require('../../../database/models/report/reportModel');

class ReportRepository {
  async create(data) {
    return new Report(data).save();
  }

  async findDuplicate(reporterId, reportedUserId, eventId) {
    return Report.findOne({ reporterId, reportedUserId, eventId: eventId || null });
  }

  async countAgainstSince(reportedUserId, since) {
    return Report.countDocuments({ reportedUserId, createdAt: { $gte: since } });
  }
}

module.exports = ReportRepository;
