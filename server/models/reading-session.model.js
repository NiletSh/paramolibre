const db = require('../config/db');

function normalize(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    book_id: Number(row.book_id),
    reading_mode: row.reading_mode === 'virtual' ? 'virtual' : 'fisico',
    checked_out_at: row.checked_out_at,
    returned_at: row.returned_at,
    reading_duration_minutes: row.reading_duration_minutes == null ? null : Number(row.reading_duration_minutes),
    comprehension_status: row.comprehension_status,
    comprehension_questions_skipped: Number(row.comprehension_questions_skipped || 0),
    comprehension_questions_answered: Number(row.comprehension_questions_answered || 0),
    comprehension_score: row.comprehension_score == null ? null : Number(row.comprehension_score),
    ai_qualitative_summary: row.ai_qualitative_summary || null,
    earned_reader_points: Number(row.earned_reader_points || 0),
    title: row.title || null,
    author: row.author || null,
    description: row.description || null
  };
}

function httpError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

class ReadingSession {
  static normalize(row) {
    return normalize(row);
  }

  static async findById(id) {
    const [rows] = await db.execute(
      `SELECT rs.*, l.titulo AS title, l.autor AS author, l.descripcion AS description
       FROM reading_sessions rs
       JOIN libros l ON l.id = rs.book_id
       WHERE rs.id = ?
       LIMIT 1`,
      [id]
    );
    return normalize(rows[0]);
  }

  static async findPendingByUser(userId) {
    const [rows] = await db.execute(
      `SELECT rs.*, l.titulo AS title, l.autor AS author, l.descripcion AS description
       FROM reading_sessions rs
       JOIN libros l ON l.id = rs.book_id
       WHERE rs.user_id = ? AND rs.comprehension_status = 'PENDIENTE_VALIDACION'
       ORDER BY rs.returned_at DESC, rs.id DESC`,
      [userId]
    );
    return rows.map(normalize);
  }

  static async findActiveByBook(bookId) {
    const [rows] = await db.execute(
      `SELECT rs.*, l.titulo AS title, l.autor AS author
       FROM reading_sessions rs
       JOIN libros l ON l.id = rs.book_id
       WHERE rs.book_id = ? AND rs.comprehension_status = 'EN_CURSO'
       ORDER BY rs.checked_out_at DESC
       LIMIT 1`,
      [bookId]
    );
    return normalize(rows[0]);
  }

  static async openIfNeeded({ userId, bookId, readingMode = 'fisico' }) {
    const mode = readingMode === 'virtual' ? 'virtual' : 'fisico';
    const existing = await ReadingSession.findActiveByBook(bookId);
    if (existing) {
      if (existing.user_id !== Number(userId)) {
        throw httpError('Este libro ya tiene una lectura activa', 409);
      }
      if (existing.reading_mode !== mode) {
        throw httpError('Este libro ya está abierto en otra modalidad', 409);
      }
      return existing;
    }

    const [result] = await db.execute(
      `INSERT INTO reading_sessions (user_id, book_id, reading_mode, comprehension_status)
       VALUES (?, ?, ?, 'EN_CURSO')`,
      [userId, bookId, mode]
    );
    return ReadingSession.findById(result.insertId);
  }

  static async closeActiveByBook(bookId) {
    const active = await ReadingSession.findActiveByBook(bookId);
    if (!active || active.reading_mode !== 'fisico') return null;

    await db.execute(
      `UPDATE reading_sessions
       SET returned_at = NOW(),
           reading_duration_minutes = GREATEST(1, TIMESTAMPDIFF(MINUTE, checked_out_at, NOW())),
           comprehension_status = 'PENDIENTE_VALIDACION'
       WHERE id = ? AND comprehension_status = 'EN_CURSO'`,
      [active.id]
    );
    return ReadingSession.findById(active.id);
  }

  static async returnForUser({ bookId, userId }) {
    const [rows] = await db.execute(
      `SELECT id, comprehension_status
       FROM reading_sessions
       WHERE book_id = ? AND user_id = ?
         AND comprehension_status IN ('EN_CURSO', 'PENDIENTE_VALIDACION')
       ORDER BY CASE WHEN comprehension_status = 'EN_CURSO' THEN 0 ELSE 1 END,
                checked_out_at DESC, id DESC
       LIMIT 1`,
      [bookId, userId]
    );
    if (!rows[0]) throw httpError('No hay una lectura activa para este libro', 404);

    const sessionId = Number(rows[0].id);
    if (rows[0].comprehension_status === 'EN_CURSO') {
      await db.execute(
        `UPDATE reading_sessions
         SET returned_at = NOW(),
             reading_duration_minutes = GREATEST(1, TIMESTAMPDIFF(MINUTE, checked_out_at, NOW())),
             comprehension_status = 'PENDIENTE_VALIDACION'
         WHERE id = ? AND user_id = ? AND comprehension_status = 'EN_CURSO'`,
        [sessionId, userId]
      );
    }
    return ReadingSession.findById(sessionId);
  }

  static async markValidated(id, { score, summary, points }) {
    await db.execute(
      `UPDATE reading_sessions
       SET comprehension_status = 'VALIDADO',
           comprehension_score = ?,
           ai_qualitative_summary = ?,
           earned_reader_points = ?
       WHERE id = ?`,
      [score, summary, points, id]
    );
    return ReadingSession.findById(id);
  }

  static async getSkipStatus(userId) {
    const [rows] = await db.execute(
      'SELECT comprehension_skips_used FROM usuarios WHERE id = ? LIMIT 1',
      [userId]
    );
    if (!rows[0]) throw httpError('Usuario no encontrado', 404);
    const used = Math.min(2, Number(rows[0].comprehension_skips_used || 0));
    return { skips_used: used, skips_remaining: 2 - used };
  }

  static async recordAnswers({ sessionId, userId, answeredQuestions, answers }) {
    const targetCount = Number(answeredQuestions);
    if (!Number.isInteger(targetCount) || targetCount < 0 || targetCount > 2) {
      throw httpError('answered_questions debe ser un entero entre 0 y 2', 400);
    }

    const connection = await db.getConnection();
    let transactionStarted = false;
    try {
      await connection.beginTransaction();
      transactionStarted = true;
      const [rows] = await connection.execute(
        `SELECT comprehension_status, comprehension_questions_answered,
                comprehension_questions_skipped, comprehension_answers
         FROM reading_sessions
         WHERE id = ? AND user_id = ?
         FOR UPDATE`,
        [sessionId, userId]
      );
      if (!rows[0]) throw httpError('Sesión de lectura no encontrada', 404);
      if (rows[0].comprehension_status !== 'PENDIENTE_VALIDACION') {
        throw httpError('La sesión todavía no está lista para la conversación de cierre', 409);
      }

      const currentCount = Number(rows[0].comprehension_questions_answered || 0);
      const skippedCount = Number(rows[0].comprehension_questions_skipped || 0);
      if (targetCount + skippedCount > 2) {
        throw httpError('La conversación ya resolvió las dos preguntas de esta lectura', 409);
      }
      if (targetCount < currentCount) {
        throw httpError('La conversación ya avanzó; actualiza la página para continuar', 409);
      }
      const savedAnswersRaw = rows[0].comprehension_answers
        ? JSON.parse(rows[0].comprehension_answers)
        : [];
      if (!Array.isArray(savedAnswersRaw) || savedAnswersRaw.length !== currentCount) {
        throw httpError('No se pudo leer el historial de respuestas de esta sesión', 500);
      }
      const savedAnswers = savedAnswersRaw.map((entry) => {
        if (typeof entry === 'string') {
          return { question: '', answer: entry };
        }
        if (entry && typeof entry.answer === 'string') {
          return {
            question: typeof entry.question === 'string' ? entry.question : '',
            answer: entry.answer
          };
        }
        throw httpError('No se pudo leer el historial de respuestas de esta sesión', 500);
      });

      const newAnswersCount = targetCount - currentCount;
      if (newAnswersCount > answers.length) {
        throw httpError('Faltan respuestas para avanzar la conversación', 400);
      }
      const nextAnswers = savedAnswers.concat(newAnswersCount ? answers.slice(-newAnswersCount) : []);
      if (newAnswersCount) {
        await connection.execute(
          `UPDATE reading_sessions
           SET comprehension_questions_answered = ?,
               comprehension_answers = ?
           WHERE id = ?`,
          [targetCount, JSON.stringify(nextAnswers), sessionId]
        );
      }
      await connection.commit();
      transactionStarted = false;
      return { answered_questions: targetCount, answers: nextAnswers };
    } catch (error) {
      if (transactionStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  static async skipQuestion({ sessionId, userId, answeredQuestions }) {
    const answered = Number(answeredQuestions);
    if (!Number.isInteger(answered) || answered < 0 || answered > 2) {
      throw httpError('answered_questions debe ser un entero entre 0 y 2', 400);
    }
    if (answered >= 2) {
      throw httpError('Ya no quedan preguntas por responder u omitir en esta lectura', 409);
    }

    const connection = await db.getConnection();
    let transactionStarted = false;
    try {
      await connection.beginTransaction();
      transactionStarted = true;

      const [users] = await connection.execute(
        'SELECT comprehension_skips_used FROM usuarios WHERE id = ? FOR UPDATE',
        [userId]
      );
      if (!users[0]) throw httpError('Usuario no encontrado', 404);

      const skipsUsed = Number(users[0].comprehension_skips_used || 0);
      if (skipsUsed >= 2) {
        throw httpError('Ya utilizaste tus dos oportunidades para omitir preguntas. Responde esta para continuar.', 409);
      }

      let sessionSkipped = 0;
      let omitted = false;
      if (sessionId) {
        const [sessions] = await connection.execute(
          `SELECT comprehension_status, comprehension_questions_skipped, comprehension_questions_answered
           FROM reading_sessions
           WHERE id = ? AND user_id = ?
           FOR UPDATE`,
          [sessionId, userId]
        );
        if (!sessions[0]) throw httpError('Sesión de lectura no encontrada', 404);
        if (sessions[0].comprehension_status !== 'PENDIENTE_VALIDACION') {
          throw httpError('Esta lectura ya no está pendiente de conversación', 409);
        }

        sessionSkipped = Number(sessions[0].comprehension_questions_skipped || 0);
        const sessionAnswered = Number(sessions[0].comprehension_questions_answered || 0);
        if (answered !== sessionAnswered) {
          throw httpError('La conversación ya avanzó; actualiza la página para continuar', 409);
        }
        if (answered + sessionSkipped >= 2) {
          throw httpError('Ya no quedan preguntas por responder u omitir en esta lectura', 409);
        }
        sessionSkipped += 1;
        omitted = sessionSkipped === 2;
        await connection.execute(
          `UPDATE reading_sessions
           SET comprehension_questions_skipped = ?,
               comprehension_status = ?
           WHERE id = ?`,
          [sessionSkipped, omitted ? 'OMITIDO' : 'PENDIENTE_VALIDACION', sessionId]
        );
      }

      const nextSkipsUsed = skipsUsed + 1;
      await connection.execute(
        'UPDATE usuarios SET comprehension_skips_used = ? WHERE id = ?',
        [nextSkipsUsed, userId]
      );
      await connection.commit();
      transactionStarted = false;

      return {
        skips_used: nextSkipsUsed,
        skips_remaining: 2 - nextSkipsUsed,
        questions_skipped: sessionSkipped,
        omitted
      };
    } catch (error) {
      if (transactionStarted) await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }
}

module.exports = ReadingSession;
