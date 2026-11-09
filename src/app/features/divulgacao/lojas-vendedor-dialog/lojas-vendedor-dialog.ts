import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { ConfigService, LojaVendedor, MAX_LOJAS_VENDEDOR } from '../../../core/services/config.service';
import { ConfirmacaoService } from '../../../core/services/confirmacao.service';
import { Info } from '../../../shared/info/info';

/** Formulário de adicionar/editar uma loja (null = fechado). */
interface FormLoja {
  /** Loja sendo editada; vazio = nova. */
  id: string;
  nome: string;
  url: string;
}

/**
 * Janela "Em quais lojas do Mercado Livre o X garimpa?": o cadastro das lojas (da conta toda —
 * adicionar, editar, pausar e remover gravam na hora) e a escolha das lojas deste grupo, que só
 * volta no "Usar" (o "Cancelar", Esc ou clicar fora deixa a escolha como estava).
 */
@Component({
  selector: 'app-lojas-vendedor-dialog',
  imports: [Info],
  standalone: true,
  templateUrl: './lojas-vendedor-dialog.html',
  styleUrl: './lojas-vendedor-dialog.scss',
})
export class LojasVendedorDialog implements OnInit {
  private configService = inject(ConfigService);
  private confirmacao = inject(ConfirmacaoService);

  /** Apelido do grupo, para o título. */
  readonly nome = input.required<string>();
  /** Lojas que o grupo já garimpa (ids). */
  readonly selecionadas = input.required<string[]>();

  readonly concluir = output<string[]>();
  readonly cancelar = output<void>();

  protected readonly maxLojas = MAX_LOJAS_VENDEDOR;
  protected readonly marcadas = signal<string[]>([]);
  protected readonly form = signal<FormLoja | null>(null);
  protected readonly gravando = signal(false);
  protected readonly erro = signal<string | null>(null);

  protected readonly lojas = computed<LojaVendedor[]>(() => this.configService.config()?.lojasVendedor ?? []);

  /** Escolha que aponta para loja que não existe mais não conta. */
  protected readonly marcadasValidas = computed(() => {
    const ids = new Set(this.lojas().map((l) => l.id));
    return this.marcadas().filter((id) => ids.has(id));
  });

  ngOnInit(): void {
    this.marcadas.set([...this.selecionadas()]);
    // Nenhuma loja cadastrada ainda: já abre o formulário.
    if (!this.lojas().length) this.novaLoja();
  }

  protected marcada(id: string): boolean {
    return this.marcadas().includes(id);
  }

  alternar(id: string): void {
    this.marcadas.set(this.marcada(id) ? this.marcadas().filter((x) => x !== id) : [...this.marcadas(), id]);
  }

  protected situacao(l: LojaVendedor): { texto: string; tipo: 'ok' | 'erro' | 'neutro' } {
    if (!l.ativa) return { texto: 'Pausada — o robô não garimpa nela', tipo: 'neutro' };
    if (l.lidoOk === false) return { texto: l.aviso ? `Problema na última leitura: ${l.aviso}` : 'Problema na última leitura', tipo: 'erro' };
    if (l.lidoEm) return { texto: `Lida pela última vez ${quando(l.lidoEm)}`, tipo: 'ok' };
    return { texto: 'Ainda não lida — o robô lê na vez de um grupo que garimpa nela', tipo: 'neutro' };
  }

  // ---- cadastro (grava na hora) ----------------------------------------------

  novaLoja(): void {
    if (this.lojas().length >= MAX_LOJAS_VENDEDOR) {
      this.erro.set(`No máximo ${MAX_LOJAS_VENDEDOR} lojas cadastradas.`);
      return;
    }
    this.erro.set(null);
    this.form.set({ id: '', nome: '', url: '' });
  }

  editar(l: LojaVendedor): void {
    this.erro.set(null);
    this.form.set({ id: l.id, nome: l.nome, url: l.url });
  }

  atualizarForm(campo: 'nome' | 'url', valor: string): void {
    this.form.update((f) => (f ? { ...f, [campo]: valor } : f));
  }

  fecharForm(): void {
    this.form.set(null);
    this.erro.set(null);
  }

  async salvarForm(): Promise<void> {
    const f = this.form();
    if (!f || this.gravando()) return;
    const url = f.url.trim();
    if (!url) {
      this.erro.set('Cole o link da loja.');
      return;
    }
    if (!/mercadolivre\.com/i.test(url)) {
      this.erro.set('O link precisa ser de uma loja do Mercado Livre (mercadolivre.com.br).');
      return;
    }
    const nova = !f.id;
    const id = f.id || crypto.randomUUID();
    const item = { id, nome: f.nome.trim(), url };
    const lista = nova
      ? [...this.lojas().map(paraGravar), { ...item, ativa: true }]
      : this.lojas().map((l) => (l.id === id ? { ...paraGravar(l), ...item } : paraGravar(l)));
    if (await this.gravar(lista)) {
      this.form.set(null);
      // Loja nova já entra marcada para este grupo.
      if (nova && !this.marcada(id)) this.marcadas.set([...this.marcadas(), id]);
    }
  }

  async alternarAtiva(l: LojaVendedor): Promise<void> {
    await this.gravar(this.lojas().map((x) => (x.id === l.id ? { ...paraGravar(x), ativa: !x.ativa } : paraGravar(x))));
  }

  async remover(l: LojaVendedor): Promise<void> {
    const ok = await this.confirmacao.pedir({
      titulo: `Remover a loja "${l.nome}"?`,
      texto:
        'O robô para de garimpar nela em todos os grupos, e os produtos que vieram dela saem do estoque deles. ' +
        'Para só parar por um tempo, use "Pausar".',
      confirmar: 'Remover',
      perigo: true,
    });
    if (!ok) return;
    if (await this.gravar(this.lojas().filter((x) => x.id !== l.id).map(paraGravar))) {
      this.marcadas.set(this.marcadas().filter((id) => id !== l.id));
      if (this.form()?.id === l.id) this.form.set(null);
    }
  }

  private async gravar(lista: Pick<LojaVendedor, 'id' | 'nome' | 'url' | 'ativa'>[]): Promise<boolean> {
    this.erro.set(null);
    this.gravando.set(true);
    const r = await this.configService.salvar({ lojasVendedor: lista });
    this.gravando.set(false);
    if (!r.ok) this.erro.set(r.erro ?? 'Não consegui salvar a loja.');
    return r.ok;
  }

  usar(): void {
    this.concluir.emit(this.marcadasValidas());
  }
}

/** Só o que a API grava (o resto é o que o robô anotou). */
function paraGravar(l: LojaVendedor): Pick<LojaVendedor, 'id' | 'nome' | 'url' | 'ativa'> {
  return { id: l.id, nome: l.nome, url: l.url, ativa: l.ativa };
}

/** "hoje às 14:05", "ontem às 09:10", "em 03/11 às 18:00". */
function quando(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dia = (x: Date) => x.toLocaleDateString('pt-BR');
  const hoje = new Date();
  const ontem = new Date(hoje.getTime() - 86400000);
  if (dia(d) === dia(hoje)) return `hoje às ${hora}`;
  if (dia(d) === dia(ontem)) return `ontem às ${hora}`;
  return `em ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${hora}`;
}
