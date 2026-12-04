import PgObject from 'pgobject';

// Учёт разборов анализов через Gemini — см. install/steps/26.sql.
export default class LabAnalysisModel extends PgObject {
  static get schema() {
    return {
      id: {
        pk: true
      },
      user_id: {
        required: true
      },
      report_id: {},
      status: {
        default: 'processing'
      },
      plan: {},
      model: {},
      input_tokens: {},
      output_tokens: {},
      thinking_tokens: {},
      error_message: {},
      ctime: {
        default: new Date()
      },
      utime: {}
    };
  }

  static get table() {
    return 'lab_analysis';
  }

  async update() {
    this.f.utime = new Date();
    return super.update();
  }

  // Разборы пользователя за последние `days` дней, новые первыми.
  static async getRecentByUser(userId, days) {
    return LabAnalysisModel.select(
      `WHERE user_id = $1 AND ctime > now() - make_interval(days => $2) ORDER BY ctime DESC`,
      [userId, days]
    );
  }

  // Сколько разборов запущено на всём сервере за последние сутки.
  static async countLastDay() {
    const data = await LabAnalysisModel.query(`SELECT count(*)::int AS n FROM lab_analysis WHERE ctime > now() - interval '1 day'`, []);
    return data.rows[0].n;
  }
}
