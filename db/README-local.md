# Banco SQL local do Guaxi

O servidor local usa SQLite nativo do Node e cria automaticamente:

- `db/guaxi-local.sqlite`: banco SQL local.
- `db/uploads/`: arquivos enviados pelo site.

## Como rodar

```powershell
node server.mjs
```

Ou, no Windows, de dois cliques em:

```text
run-local.cmd
```

Depois abra:

- Site: http://localhost:5500
- Admin: http://localhost:5500/admin.html

## Inicializar sem abrir o site

```powershell
node server.mjs --init-db
```

## Ver o banco

Abra `db/guaxi-local.sqlite` em qualquer cliente SQLite, como DB Browser for SQLite.

As tabelas principais sao:

- `app_state`: guarda usuarios, posts, mensagens, pedidos, stories e moderacao como JSON sincronizado pelo site.
- `media`: guarda metadados dos uploads.
- `db/uploads`: guarda os arquivos fisicos enviados.
