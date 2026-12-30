// Painel Freelancer · camada de dados (Supabase)
// Mesma interface que o front-end usava com google.script.run:
//   getAll, saveRecord, deleteRecord, getTimerData, timerStart, timerStop, timerDiscard
// As regras de validação são as do Code.gs; o banco repete as principais
// (check, chaves estrangeiras, RLS), então nada passa só porque o navegador deixou.

(function () {
'use strict';

const cfg = window.PAINEL_CONFIG;
const sb = window.supabase.createClient(cfg.url, cfg.chave, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

/* ---------- esquema (igual ao Code.gs, mais os campos novos) ---------- */
const SCHEMA = {
  clientes: ['id', 'nome', 'contato', 'email', 'telefone', 'status', 'observacoes', 'criadoEm'],
  projetos: ['id', 'clienteId', 'nome', 'tipo', 'status', 'cobranca', 'valor', 'horasEstimadas', 'inicio', 'prazo', 'observacoes', 'criadoEm', 'valorHoraExtra', 'diaVencimento'],
  horas: ['id', 'projetoId', 'data', 'horas', 'descricao', 'criadoEm'],
  cobrancas: ['id', 'projetoId', 'descricao', 'valor', 'vencimento', 'status', 'pagoEm', 'criadoEm', 'referencia'],
};
const NUMERICAS = {
  projetos: ['valor', 'horasEstimadas', 'valorHoraExtra', 'diaVencimento'],
  horas: ['horas'],
  cobrancas: ['valor'],
};
const DATAS = {
  projetos: ['inicio', 'prazo'],
  horas: ['data'],
  cobrancas: ['vencimento', 'pagoEm'],
};
const OPCOES = {
  statusCliente: ['Ativo', 'Prospect', 'Inativo'],
  statusProjeto: ['Planejado', 'Em andamento', 'Pausado', 'Concluído', 'Cancelado'],
  cobranca: ['Fixo', 'Hora', 'Mensal'],
  statusCobranca: ['Pendente', 'Pago'],
};
const LISTAS = {
  clientes: { status: 'statusCliente' },
  projetos: { status: 'statusProjeto', cobranca: 'cobranca' },
  cobrancas: { status: 'statusCobranca' },
};
const MSG_FK = {
  projetos: 'Cliente não encontrado.',
  horas: 'Projeto não encontrado.',
  cobrancas: 'Projeto não encontrado.',
};
const MSG_DEL = {
  clientes: 'Este cliente tem projetos. Exclua os projetos antes ou marque o cliente como Inativo.',
  projetos: 'Este projeto tem horas ou cobranças. Marque-o como Concluído ou Cancelado em vez de excluir.',
};

/* ---------- utilidades ---------- */
const temProp = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const num = v => { const n = Number(String(v == null ? '' : v).replace(',', '.')); return isNaN(n) ? 0 : n; };
const fmtSP = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
const hoje = () => fmtSP.format(new Date()); // yyyy-MM-dd no fuso de São Paulo

function conferirTabela(t) {
  if (!SCHEMA[t]) throw new Error('Tabela inválida.');
}

/** Linha do banco -> objeto como o front-end espera (texto vazio em vez de null). */
function paraFront(t, row) {
  const nums = NUMERICAS[t] || [];
  const o = {};
  SCHEMA[t].forEach(c => {
    const v = row[c];
    o[c] = nums.includes(c) ? num(v) : (v == null ? '' : String(v));
  });
  if (t === 'cobrancas') o.automatica = !!row.automatica;
  return o;
}

/** Objeto do front-end -> colunas do banco ('' vira null em datas e referência). */
function paraBanco(t, d) {
  const datas = DATAS[t] || [];
  const out = {};
  SCHEMA[t].forEach(c => {
    if (c === 'id' || c === 'criadoEm' || !temProp(d, c)) return;
    let v = d[c];
    if ((datas.includes(c) || c === 'referencia') && v === '') v = null;
    out[c] = v;
  });
  return out;
}

/** Copia só as colunas conhecidas, convertendo tipos. Nunca aceita criadoEm do navegador. */
function filtrar(t, rec) {
  const nums = NUMERICAS[t] || [];
  const out = {};
  SCHEMA[t].forEach(c => {
    if (c === 'criadoEm' || !temProp(rec, c)) return;
    const v = rec[c];
    if (nums.includes(c)) out[c] = num(v);
    else out[c] = String(v == null ? '' : v).trim().slice(0, c === 'observacoes' ? 2000 : 500);
  });
  return out;
}

function listaEmails(s) {
  return String(s || '').split(/[\s,;]+/).map(e => e.trim()).filter(Boolean);
}

function normalizar(t, d) {
  if (t === 'clientes' && !d.status) d.status = 'Ativo';
  // Vários e-mails no mesmo campo: aceita vírgula, ponto e vírgula ou espaço e guarda "a@x.com, b@y.com".
  if (t === 'clientes' && typeof d.email === 'string') d.email = listaEmails(d.email).join(', ');
  if (t === 'projetos') {
    if (!d.status) d.status = 'Planejado';
    if (!d.cobranca) d.cobranca = 'Fixo';
    if (!d.diaVencimento) d.diaVencimento = 10;
  }
  if (t === 'cobrancas') {
    if (!d.status) d.status = 'Pendente';
    if (d.status === 'Pago' && !d.pagoEm) d.pagoEm = hoje();
    if (d.status === 'Pendente') d.pagoEm = '';
  }
}

function validar(t, d) {
  const exige = (c, msg) => { if (d[c] === '' || d[c] == null) throw new Error(msg); };
  if (t === 'clientes') {
    exige('nome', 'Informe o nome do cliente.');
    const ruim = listaEmails(d.email).find(e => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    if (ruim) throw new Error(`E-mail inválido: ${ruim}. Para mais de um, separe por vírgula.`);
  }
  if (t === 'projetos') {
    exige('nome', 'Informe o nome do projeto.');
    exige('clienteId', 'Escolha o cliente do projeto.');
    if (d.valor < 0 || d.horasEstimadas < 0 || d.valorHoraExtra < 0) throw new Error('Valores não podem ser negativos.');
    if (!(Number.isInteger(d.diaVencimento) && d.diaVencimento >= 1 && d.diaVencimento <= 28)) {
      throw new Error('O dia do vencimento deve ser um número entre 1 e 28.');
    }
  }
  if (t === 'horas') {
    exige('projetoId', 'Escolha o projeto.');
    exige('data', 'Informe a data.');
    if (!(d.horas > 0 && d.horas <= 24)) throw new Error('Informe um valor de horas entre 0,25 e 24.');
  }
  if (t === 'cobrancas') {
    exige('projetoId', 'Escolha o projeto da cobrança.');
    if (d.valor < 0) throw new Error('O valor não pode ser negativo.');
    if (d.referencia && !/^\d{4}-(0[1-9]|1[0-2])$/.test(d.referencia)) throw new Error('Mês de referência inválido.');
  }
  (DATAS[t] || []).forEach(c => {
    if (d[c] && !/^\d{4}-\d{2}-\d{2}$/.test(d[c])) throw new Error('Data inválida no campo "' + c + '".');
  });
  const listas = LISTAS[t] || {};
  Object.keys(listas).forEach(c => {
    if (!OPCOES[listas[c]].includes(d[c])) throw new Error('Valor inválido no campo "' + c + '".');
  });
}

/* ---------- erros do banco em português ---------- */
function erro(e, ctx) {
  ctx = ctx || {};
  if (!e) return new Error('Erro desconhecido.');
  const code = e.code || '';
  const msg = e.message || String(e);
  if (code === '23503') return new Error(ctx.del || ctx.fk || 'Registro relacionado não encontrado.');
  if (code === '23505') return new Error('Já existe uma cobrança deste projeto para esse mês de referência.');
  if (code === '23514' || code === '22P02') return new Error('Valor inválido. Confira os campos.');
  if (code === 'P0001') return new Error(msg); // mensagens das funções do banco, já em português
  if (code === '42501' || code === 'PGRST301' || code === 'PGRST303' || e.status === 401) {
    setTimeout(irParaEntrar, 1500);
    return new Error('Sessão expirada. Entre de novo.');
  }
  if (/fetch|network|Failed to fetch|NetworkError/i.test(msg)) return new Error('Sem conexão com o banco. Confira a internet e tente de novo.');
  return new Error(msg);
}

/* ---------- acesso ---------- */
const PAGINAS = ['index.html', 'timer.html', 'seguranca.html'];

function irParaEntrar() {
  const atual = location.pathname.split('/').pop() || 'index.html';
  const volta = PAGINAS.includes(atual) ? atual : 'index.html';
  location.replace('entrar.html?volta=' + encodeURIComponent(volta));
}

/** 'nenhum' (sem login), 'aal1' (só senha) ou 'aal2' (senha + autenticador). */
async function nivel() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return 'nenhum';
  const { data, error } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) return 'nenhum';
  return data.currentLevel;
}

async function exigirAcesso() {
  if (await nivel() !== 'aal2') {
    irParaEntrar();
    throw new Error('Abrindo a tela de login…');
  }
}

async function sair(global) {
  await sb.auth.signOut({ scope: global ? 'global' : 'local' });
  location.replace('entrar.html');
}

/* ---------- leitura ---------- */
// coluna da chave de cada tabela (a ordem fixa é necessária para paginar sem pular linhas)
const CHAVE = { cronometros: 'projetoId' };

async function lerTudo(t) {
  const passo = 1000, out = []; // a API devolve no máximo 1000 linhas por vez
  for (let de = 0; ; de += passo) {
    const { data, error } = await sb.from(t).select('*').order(CHAVE[t] || 'id').range(de, de + passo - 1);
    if (error) throw erro(error);
    out.push(...data);
    if (data.length < passo) return out;
  }
}

/* ---------- configurações (dados de pagamento do e-mail de cobrança) ---------- */
const CAMPOS_CONFIG = { pix: 200, favorecido: 200, banco: 500, assinatura: 200 };

async function lerConfig() {
  const { data, error } = await sb.from('config').select('*').eq('id', 1).maybeSingle();
  if (error) {
    // tabela ainda não criada (04-config.sql não rodou): o painel funciona sem ela
    if (error.code === 'PGRST205' || error.code === '42P01') return {};
    throw erro(error);
  }
  const out = {};
  Object.keys(CAMPOS_CONFIG).forEach(k => { out[k] = data && data[k] ? String(data[k]) : ''; });
  return out;
}

async function getConfig() {
  await exigirAcesso();
  return lerConfig();
}

async function saveConfig(cfg) {
  await exigirAcesso();
  const linha = { id: 1 };
  Object.keys(CAMPOS_CONFIG).forEach(k => { linha[k] = String((cfg || {})[k] || '').trim().slice(0, CAMPOS_CONFIG[k]); });
  const { error } = await sb.from('config').upsert(linha);
  if (error) {
    if (error.code === 'PGRST205' || error.code === '42P01') throw new Error('Falta criar a tabela de configurações (rode o 04-config.sql no Supabase).');
    throw erro(error);
  }
  return linha;
}

let cobrancasConferidas = false;

async function getAll() {
  await exigirAcesso();
  if (!cobrancasConferidas) {
    // Plano B do robô do dia 1: se a cobrança do mês fechado não existir, cria agora.
    cobrancasConferidas = true;
    await sb.rpc('gerar_cobrancas_pendentes');
  }
  const tabs = ['clientes', 'projetos', 'horas', 'cobrancas'];
  const [dados, config] = await Promise.all([Promise.all(tabs.map(lerTudo)), lerConfig()]);
  const out = { opcoes: OPCOES, hoje: hoje(), urlApp: '', config };
  tabs.forEach((t, i) => { out[t] = dados[i].map(r => paraFront(t, r)); });
  return out;
}

/* ---------- escrita ---------- */
async function saveRecord(t, rec) {
  conferirTabela(t);
  await exigirAcesso();
  const novo = filtrar(t, rec || {});
  let atual = {};
  if (novo.id) {
    const { data, error } = await sb.from(t).select('*').eq('id', novo.id).maybeSingle();
    if (error) throw erro(error);
    if (!data) throw new Error('Registro não encontrado. Ele pode ter sido excluído.');
    atual = paraFront(t, data);
  }
  const d = Object.assign({}, atual, novo);
  normalizar(t, d);
  validar(t, d);
  const linha = paraBanco(t, d);
  // Mudou o valor de uma cobrança automática à mão: o robô para de recalculá-la.
  if (t === 'cobrancas' && atual.automatica && num(atual.valor) !== num(d.valor)) linha.automatica = false;
  const q = novo.id ? sb.from(t).update(linha).eq('id', novo.id) : sb.from(t).insert(linha);
  const { data, error } = await q.select().single();
  if (error) throw erro(error, { fk: MSG_FK[t] });
  return paraFront(t, data);
}

async function deleteRecord(t, id) {
  conferirTabela(t);
  await exigirAcesso();
  const { data, error } = await sb.from(t).delete().eq('id', id).select('id');
  if (error) throw erro(error, { del: MSG_DEL[t] });
  if (!data || !data.length) throw new Error('Registro não encontrado. Ele pode já ter sido excluído.');
  return true;
}

/* ---------- cronômetro ---------- */
const aberto = p => p.status !== 'Concluído' && p.status !== 'Cancelado';

async function getTimerData() {
  await exigirAcesso();
  const [clientesR, horasR, projetosR, cronR, agora] = await Promise.all([
    lerTudo('clientes'), lerTudo('horas'), lerTudo('projetos'), lerTudo('cronometros'), sb.rpc('agora_ms'),
  ]);
  if (agora.error) throw erro(agora.error);
  const clientes = clientesR.map(r => paraFront('clientes', r));
  const horas = horasR.map(r => paraFront('horas', r));
  const todos = projetosR.map(r => paraFront('projetos', r));
  const dia = hoje();
  const ativos = {};
  cronR.forEach(c => { ativos[c.projetoId] = { projetoId: c.projetoId, inicioMs: Date.parse(c.iniciadoEm), descricao: c.descricao || '' }; });

  const usadas = {}, doDia = {}, noMes = {};
  horas.forEach(h => {
    usadas[h.projetoId] = (usadas[h.projetoId] || 0) + h.horas;
    if (h.data === dia) doDia[h.projetoId] = (doDia[h.projetoId] || 0) + h.horas;
    if (h.data.slice(0, 7) === dia.slice(0, 7)) noMes[h.projetoId] = (noMes[h.projetoId] || 0) + h.horas;
  });
  const nomeCliente = id => { const c = clientes.find(x => x.id === id); return c ? c.nome : ''; };
  const nomes = {};
  todos.forEach(p => { nomes[p.id] = p.nome; });

  const projetos = todos.filter(p => aberto(p) || ativos[p.id]).map(p => ({
    id: p.id, nome: p.nome, cliente: nomeCliente(p.clienteId), status: p.status,
    cobranca: p.cobranca, horasEstimadas: p.horasEstimadas,
    usadas: usadas[p.id] || 0, usadasMes: noMes[p.id] || 0, hoje: doDia[p.id] || 0,
  }));
  const hojeLista = horas.filter(h => h.data === dia)
    .map(h => ({ id: h.id, projeto: nomes[h.projetoId] || '—', horas: h.horas, descricao: h.descricao }));

  return {
    projetos, hojeLista,
    timers: Object.keys(ativos).map(k => ativos[k]),
    agoraMs: Number(agora.data), hoje: dia, urlApp: '',
  };
}

async function timerStart(projetoId, descricao) {
  await exigirAcesso();
  const { data, error } = await sb.rpc('iniciar_cronometro', { p_projeto: projetoId, p_descricao: String(descricao || '') });
  if (error) throw erro(error);
  return { timer: data.timer, agoraMs: Number(data.agoraMs) };
}

/** op = { projetoId, minutos, descricao }. Se falhar, o banco desfaz tudo e o cronômetro continua. */
async function timerStop(op) {
  op = op || {};
  const minutos = Math.round(Number(op.minutos));
  if (!(minutos >= 1 && minutos <= 1440)) throw new Error('Informe uma duração entre 1 minuto e 24 horas.');
  await exigirAcesso();
  const { data, error } = await sb.rpc('parar_cronometro', {
    p_projeto: op.projetoId, p_minutos: minutos,
    p_descricao: op.descricao === undefined ? null : String(op.descricao),
  });
  if (error) throw erro(error, { fk: MSG_FK.horas });
  return paraFront('horas', data);
}

async function timerDiscard(projetoId) {
  await exigirAcesso();
  const { error } = await sb.from('cronometros').delete().eq('projetoId', projetoId);
  if (error) throw erro(error);
  return true;
}

/* ---------- ponto único de chamada (substitui google.script.run) ---------- */
const API = { getAll, saveRecord, deleteRecord, getTimerData, timerStart, timerStop, timerDiscard, getConfig, saveConfig };
async function chamar(fn, ...a) {
  if (!API[fn]) throw new Error('Função desconhecida: ' + fn);
  try { return await API[fn](...a); }
  catch (e) { throw e instanceof Error ? e : erro(e); }
}

window.Dados = { sb, chamar, exigirAcesso, nivel, sair, irParaEntrar, hoje, PAGINAS };
})();
