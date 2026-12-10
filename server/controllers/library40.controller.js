const ReadingSession = require('../models/reading-session.model');
const Book = require('../models/book.model');
const { buildOverview, buildReaderCapital } = require('../services/library40-analytics.service');
const { seedOverview } = require('../data/library40-seed');

exports.overview = async (req, res) => {
  try {
    const data = await buildOverview();
    res.json(data);
  } catch (error) {
    console.error('Analítica Biblioteca 4.0:', error.message);
    const demo = seedOverview();
    demo.warning = 'No se pudo leer la base; se muestran datos de demostración.';
    res.json(demo);
  }
};

exports.capital = async (req, res) => {
  try {
    const capital = await buildReaderCapital(Number(req.userId));
    res.json(capital);
  } catch (error) {
    console.error('Capital lector:', error.message);
    res.status(500).json({ message: 'No se pudo leer el capital lector' });
  }
};

exports.pending = async (req, res) => {
  try {
    const sessions = await ReadingSession.findPendingByUser(Number(req.userId));
    res.json({ sessions });
  } catch (error) {
    console.error('Sesiones pendientes:', error.message);
    res.status(500).json({ message: 'No se pudieron leer las sesiones de lectura' });
  }
};

exports.startSession = async (req, res) => {
  const bookId = Number(req.body.book_id || req.body.bookId);
  const readingMode = req.body.mode;
  if (!Number.isInteger(bookId) || bookId < 1) {
    return res.status(400).json({ message: 'book_id debe ser un entero positivo' });
  }
  if (!['fisico', 'virtual'].includes(readingMode)) {
    return res.status(400).json({ message: 'mode debe ser "fisico" o "virtual"' });
  }

  try {
    const book = await Book.findById(bookId);
    if (!book) return res.status(404).json({ message: 'Libro no encontrado' });
    if (book.status !== 'available') {
      return res.status(409).json({ message: 'Este libro no está disponible para préstamo' });
    }
    const session = await ReadingSession.openIfNeeded({
      userId: Number(req.userId),
      bookId,
      readingMode
    });
    if (readingMode === 'fisico') {
      await Book.updateDigitalTwin(bookId, { shelf_presence: 'away' });
    }
    return res.json({ session });
  } catch (error) {
    console.error('Inicio de sesión de lectura:', error.message);
    return res.status(error.status || 500).json({
      message: error.message || 'No se pudo iniciar la lectura'
    });
  }
};

exports.returnSession = async (req, res) => {
  const bookId = Number(req.body.book_id || req.body.bookId);
  if (!Number.isInteger(bookId) || bookId < 1) {
    return res.status(400).json({ message: 'book_id debe ser un entero positivo' });
  }

  try {
    const session = await ReadingSession.returnForUser({
      bookId,
      userId: Number(req.userId)
    });
    if (session.reading_mode === 'fisico') {
      await Book.updateDigitalTwin(bookId, { shelf_presence: 'present' });
    }
    return res.json({ session });
  } catch (error) {
    console.error('Devolución de sesión de lectura:', error.message);
    return res.status(error.status || 500).json({
      message: error.message || 'No se pudo devolver el libro'
    });
  }
};
