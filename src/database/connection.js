const mongoose = require('mongoose');
const PasswordResetToken = require('./models/passwordResetToken/passwordResetTokenModel');

const connectDatabase = async () => {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/panelinha_db';
  try {
    await mongoose.connect(uri);
    console.log('Connected to MongoDB');
  } catch (error) {
    // Sem a URI no log: ela pode ter usuário e senha
    console.error('MongoDB connection error:', error.message);
    process.exit(1);
  }

  // Tokens de reset antigos (guardados em texto puro, sem tokenHash) deixam de valer:
  // apaga antes do syncIndexes, senão o índice único de tokenHash falharia com vários nulos.
  try {
    await PasswordResetToken.collection.deleteMany({ tokenHash: { $exists: false } });
  } catch (error) {
    console.warn('Não foi possível remover tokens de reset antigos:', error.message);
  }

  // O TTL do token de reset mudou: syncIndexes recria o índice com a opção nova
  // (o Mongo não altera um índice existente sozinho) e remove o índice antigo de token.
  try {
    await PasswordResetToken.syncIndexes();
  } catch (error) {
    console.warn('Não foi possível sincronizar índices de PasswordResetToken:', error.message);
  }
};

module.exports = connectDatabase;
