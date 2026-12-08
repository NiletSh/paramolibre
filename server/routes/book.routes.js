const express = require('express');
const router = express.Router();
const bookController = require('../controllers/book.controller');
const shelfController = require('../controllers/shelf.controller');
const upload = require('../middlewares/upload');
const { authenticate, authorize } = require('../middlewares/auth.middleware');

router.get('/', bookController.getAllBooks);
router.get('/user/:user_id', bookController.getBooksByUser);
router.get('/:id/cover', bookController.getCover);
router.get('/:id', bookController.getBookById);
router.post('/', authenticate, authorize(['admin']), upload.single('image'), bookController.createBook);
router.put('/:id/rfid', authenticate, authorize(['admin']), shelfController.linkBookCard);
router.put('/:id', authenticate, authorize(['admin']), upload.single('image'), bookController.updateBook);
router.delete('/:id', authenticate, authorize(['admin']), bookController.deleteBook);

module.exports = router;
