const { evaluateComprehension } = require('../services/comprehension.service');
const ReadingSession = require('../models/reading-session.model');

exports.evaluate = async (req, res) => {
  const sessionId = Number(req.body.session_id ?? req.body.sessionId);
  if (!sessionId) {
    return res.status(400).json({ message: 'session_id es obligatorio' });
  }

  try {
    const result = await evaluateComprehension({
      sessionId,
      userId: Number(req.userId),
      title: req.body.title || req.body.titulo,
      author: req.body.author || req.body.autor,
      answeredQuestions: req.body.answered_questions,
      messages: Array.isArray(req.body.messages) ? req.body.messages : []
    });
    res.json(result);
  } catch (error) {
    console.error('Comprensión lectora:', error.message);
    res.status(error.status || 500).json({
      message: error.message || 'No se pudo evaluar la comprensión'
    });
  }
};

exports.skipStatus = async (req, res) => {
  try {
    res.json(await ReadingSession.getSkipStatus(Number(req.userId)));
  } catch (error) {
    console.error('Omisiones de comprensión:', error.message);
    res.status(error.status || 500).json({
      message: error.message || 'No se pudo consultar el límite de omisiones'
    });
  }
};

exports.skipQuestion = async (req, res) => {
  const sessionId = Number(req.body.session_id) || null;
  try {
    const result = await ReadingSession.skipQuestion({
      sessionId,
      userId: Number(req.userId),
      answeredQuestions: req.body.answered_questions ?? 0
    });
    res.json(result);
  } catch (error) {
    console.error('Omisión de pregunta:', error.message);
    res.status(error.status || 500).json({
      message: error.message || 'No se pudo omitir la pregunta'
    });
  }
};
