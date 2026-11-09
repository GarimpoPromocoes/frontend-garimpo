import { Injectable, computed, inject, signal } from '@angular/core';
import { ConfigService, FonteProdutos, GrupoTematico } from './config.service';
import { GruposWhatsappService } from './grupos-whatsapp.service';

export type FiltroOrigem = 'todos' | FonteProdutos;

/**
 * De onde vêm os produtos de cada grupo (garimpo próprio, clonagem e/ou lojas do Mercado Livre
 * cadastradas — combináveis). A tela de Grupos mostra os cards; o cabeçalho mostra o filtro
 * (Todos / Meu garimpo / Clonagem / Lojas) e os números.
 */
@Injectable({ providedIn: 'root' })
export class GruposOrigemService {
  private configService = inject(ConfigService);
  private zap = inject(GruposWhatsappService);

  readonly filtro = signal<FiltroOrigem>('todos');

  /** Grupo sem origem gravada segue a escolha antiga da conta toda. */
  readonly fontePadrao = computed<FonteProdutos>(() =>
    this.configService.config()?.garimpo?.fonte === 'grupos' ? 'clonagem' : 'garimpo',
  );

  fonteDe(g: GrupoTematico): FonteProdutos {
    return g.fonte ?? this.fontePadrao();
  }

  /** Garimpo por loja ligado (sozinho ou junto com a modalidade principal). */
  garimpaLojas(g: GrupoTematico): boolean {
    return this.fonteDe(g) === 'lojas' || !!g.garimpoLojas;
  }

  /** "Meu garimpo" e "Clonagem" seguem a modalidade principal; "Lojas" mostra todo grupo que garimpa em loja. */
  noFiltro(g: GrupoTematico, filtro: FiltroOrigem): boolean {
    if (filtro === 'todos') return true;
    if (filtro === 'lojas') return this.garimpaLojas(g);
    return this.fonteDe(g) === filtro;
  }

  readonly contagem = computed(() => {
    const grupos = this.configService.config()?.grupos ?? [];
    const conta = (f: FiltroOrigem) => grupos.filter((g) => this.noFiltro(g, f)).length;
    return {
      todos: grupos.length,
      garimpo: conta('garimpo'),
      clonagem: conta('clonagem'),
      lojas: conta('lojas'),
      lidos: this.zap.lidos(),
    };
  });
}
