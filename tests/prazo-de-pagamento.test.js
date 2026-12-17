const UpdateEventOperation = require('../src/app/operations/event/UpdateEventOperation');
const { validarPrazoDePagamento } = require('../src/app/utils/paymentDeadline');
const { formatEvent } = require('../src/app/utils/formatters');
const { HOUR, makeEvent, mockRepo } = require('./helpers');

const daqui = (h) => new Date(Date.now() + h * HOUR).toISOString();

describe('Prazo de pagamento (só aviso)', () => {
  test('sem prazo devolve null', () => {
    expect(validarPrazoDePagamento({ paymentDeadline: null, pricePerPerson: 20 })).toBeNull();
    expect(validarPrazoDePagamento({ paymentDeadline: undefined, pricePerPerson: 20 })).toBeNull();
    expect(validarPrazoDePagamento({ paymentDeadline: '', pricePerPerson: 0 })).toBeNull();
  });

  test('aceita prazo no futuro em jogo pago', () => {
    const d = validarPrazoDePagamento({ paymentDeadline: daqui(5), pricePerPerson: 20 });
    expect(d).toBeInstanceOf(Date);
  });

  test('recusa prazo que já passou', () => {
    expect(() => validarPrazoDePagamento({ paymentDeadline: daqui(-1), pricePerPerson: 20 }))
      .toThrow(expect.objectContaining({ code: 'PAYMENT_DEADLINE_PAST' }));
  });

  test('recusa prazo em jogo de graça', () => {
    expect(() => validarPrazoDePagamento({ paymentDeadline: daqui(5), pricePerPerson: 0 }))
      .toThrow(expect.objectContaining({ code: 'PAYMENT_DEADLINE_FREE_EVENT' }));
  });

  test('a resposta do jogo traz o prazo e o recado', () => {
    const prazo = new Date(Date.now() + 5 * HOUR);
    const r = formatEvent(makeEvent({ paymentDeadline: prazo, paymentNote: 'Manda o comprovante' }), { viewerId: 'x' });
    expect(r.paymentDeadline).toBe(prazo.toISOString());
    expect(r.paymentNote).toBe('Manda o comprovante');
    const semPrazo = formatEvent(makeEvent(), { viewerId: 'x' });
    expect(semPrazo.paymentDeadline).toBeNull();
    expect(semPrazo.paymentNote).toBe('');
  });
});

describe('UpdateEventOperation com prazo de pagamento', () => {
  function setup(event) {
    const eventRepository = mockRepo(['findById', 'update'], {
      findById: async () => event,
      update: async (_id, data) => ({ ...event, ...data }),
    });
    return { op: new UpdateEventOperation({ eventRepository }), eventRepository };
  }

  test('o organizador define prazo e recado', async () => {
    const { op } = setup(makeEvent());
    const r = await op.execute('evt-1', { paymentDeadline: daqui(10), paymentNote: 'Pix até lá' }, 'creator');
    expect(r.paymentDeadline).not.toBeNull();
    expect(r.paymentNote).toBe('Pix até lá');
  });

  test('prazo no passado é recusado', async () => {
    const { op, eventRepository } = setup(makeEvent());
    await expect(op.execute('evt-1', { paymentDeadline: daqui(-2) }, 'creator')).rejects.toMatchObject({ code: 'PAYMENT_DEADLINE_PAST' });
    expect(eventRepository.update).not.toHaveBeenCalled();
  });

  test('null remove o prazo e apaga o recado', async () => {
    const { op } = setup(makeEvent({ paymentDeadline: new Date(Date.now() + 5 * HOUR), paymentNote: 'oi' }));
    const r = await op.execute('evt-1', { paymentDeadline: null }, 'creator');
    expect(r.paymentDeadline).toBeNull();
    expect(r.paymentNote).toBe('');
  });

  test('baixar o preço para zero apaga o prazo', async () => {
    const { op } = setup(makeEvent({ paymentDeadline: new Date(Date.now() + 5 * HOUR), paymentNote: 'oi' }));
    const r = await op.execute('evt-1', { pricePerPerson: 0 }, 'creator');
    expect(r.paymentDeadline).toBeNull();
  });

  test('editar outra coisa mantém o prazo que já existia', async () => {
    const { op } = setup(makeEvent({ paymentDeadline: new Date(Date.now() + 5 * HOUR) }));
    const r = await op.execute('evt-1', { clubName: 'Arena Nova' }, 'creator');
    expect(r.paymentDeadline).not.toBeNull();
  });
});
