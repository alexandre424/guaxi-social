# Deploy no Render

Este projeto esta pronto para subir como Web Service Node no Render.

## Configuracao

- Build command: `npm install`
- Start command: `npm start`
- Health check path: `/api/health`
- Node: `24.x`

O arquivo `render.yaml` ja guarda essas configuracoes para usar Blueprint.

## Passo a passo

1. Suba este projeto para um repositorio no GitHub.
2. No Render, clique em **New +** e escolha **Blueprint** usando o repositorio.
3. Confirme o servico `guaxi-social`.
4. Aguarde o deploy finalizar e abra a URL gerada pelo Render.

## Sobre banco e uploads

O servidor usa SQLite e salva uploads em disco.

No plano gratuito do Render, arquivos locais podem ser apagados quando o servico reinicia, dorme ou redeploya. Para usar em producao sem perder dados, adicione um Persistent Disk no Render e configure:

```text
GUAXI_DATA_DIR=/var/data
```

Depois monte o disco em:

```text
/var/data
```

Sem disco persistente, o site funciona para teste, mas dados e uploads nao sao garantidos.
