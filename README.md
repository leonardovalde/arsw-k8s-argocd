# Catálogo · Microservicio con Docker, Helm, ArgoCD y GitHub Actions

Microservicio de catálogo de productos (NestJS) desplegado en **Kubernetes (GKE)** con un **chart de Helm** y entregado de forma **GitOps** por **ArgoCD**. Cada commit en `main` dispara **GitHub Actions**, que prueba el código, publica la imagen y actualiza el chart; ArgoCD detecta ese commit y despliega en los entornos **dev** y **prod** sin intervención manual.

| Entorno | URL pública |
|---|---|
| Producción | https://catalogo.leostack.cloud/health |
| Desarrollo | https://catalogo-dev.leostack.cloud/health |
| ArgoCD | https://argocd.leostack.cloud |

Trabajo de la Unidad 3 de **Arquitectura de Software I** (EFIN-ARSW20266), Maestría en Arquitectura de Software, Universidad de La Sabana.

**Autor:** Jharvey Leonardo Valderrama Sepúlveda

---

## Arquitectura

```mermaid
flowchart LR
    dev[Desarrollador] -->|commit en main| gh[(GitHub<br/>arsw-k8s-argocd)]

    subgraph GA [GitHub Actions]
        direction TB
        t[Lint, build y pruebas] --> i[docker build + push<br/>ghcr.io]
        i --> u[Actualiza image.tag<br/>en values.yaml]
    end

    gh --> GA
    u -->|commit del nuevo tag| gh
    i --> reg[(GitHub Container<br/>Registry)]

    subgraph K8S [GKE]
        argo[ArgoCD] -->|helm template + apply| d[catalogo-dev<br/>1 réplica]
        argo --> p[catalogo-prod<br/>2-4 réplicas + HPA]
        argo --> cf[cloudflared<br/>2 réplicas]
    end

    user[Usuarios] -->|catalogo.leostack.cloud<br/>argocd.leostack.cloud| edge[Cloudflare]
    edge -->|túnel saliente| cf
    cf --> p
    cf --> d
    cf --> argo

    argo -->|revisa cada 60 s| gh
    reg -.->|pull de la imagen| d
    reg -.-> p
```

El pipeline **nunca toca el clúster**: su último paso es un commit. ArgoCD, que corre dentro del clúster, compara el repositorio con lo desplegado y aplica la diferencia (modelo GitOps *pull*). Así Git es la única fuente de verdad, cada despliegue queda en el historial y volver atrás es un `git revert`.

---

## Estructura del repositorio

```
.
├── src/                         # microservicio NestJS
├── test/                        # pruebas end-to-end
├── Dockerfile                   # imagen multi-stage, usuario sin privilegios
├── helm/catalogo/               # chart de Helm
│   ├── Chart.yaml
│   ├── values.yaml              # valores por defecto (el pipeline actualiza image.tag)
│   ├── values-dev.yaml          # override de desarrollo
│   ├── values-prod.yaml         # override de producción
│   └── templates/               # deployment, service, configmap, hpa, helpers
├── argocd/
│   ├── instalacion-values.yaml  # configuración de la instalación de ArgoCD
│   └── apps/                    # Applications: catalogo-dev, catalogo-prod y cloudflared
├── infra/cloudflared/           # Cloudflare Tunnel dentro del clúster
└── .github/workflows/ci-cd.yml  # pipeline CI/CD
```

---

## 1. Microservicio

API REST en **NestJS 12** (TypeScript, Node.js 24 LTS) con un catálogo en memoria.

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/productos` | Lista el catálogo |
| `GET` | `/productos/:id` | Consulta un producto |
| `POST` | `/productos` | Crea un producto |
| `PATCH` | `/productos/:id` | Actualiza un producto |
| `DELETE` | `/productos/:id` | Elimina un producto |
| `GET` | `/health` | Estado, **versión** desplegada y **entorno**; lo usan las *probes* de Kubernetes |
| `GET` | `/metrics` | Métricas en formato Prometheus |

```bash
npm ci
npm run start:dev      # http://localhost:3000
npm test               # 14 pruebas unitarias
npm run test:e2e       # 5 pruebas end-to-end
```

## 2. Contenedor Docker

El [`Dockerfile`](Dockerfile) tiene dos etapas: **builder** instala todo y compila TypeScript; **production** solo lleva las dependencias de producción y `dist/`, elimina npm y corre con el usuario `node`, no como root.

```bash
docker build -t catalogo:local .
docker run --rm -p 3000:3000 -e APP_ENV=local catalogo:local
curl http://localhost:3000/health
```

## 3. Chart de Helm

El chart [`helm/catalogo`](helm/catalogo) genera un **ConfigMap**, un **Deployment**, un **Service** y, cuando está activo, un **HorizontalPodAutoscaler**. `values.yaml` tiene los valores por defecto y cada entorno solo sobrescribe lo que cambia:

| Valor | `values.yaml` (defecto) | `values-dev.yaml` | `values-prod.yaml` |
|---|---|---|---|
| Réplicas | 1 | 1 | 2 a 4 (HPA) |
| `app.entorno` (`APP_ENV`) | local | dev | prod |
| `app.logLevel` | info | debug | warn |
| CPU *request / limit* | 50m / 250m | 25m / 150m | 100m / 500m |
| Memoria *request / limit* | 64Mi / 192Mi | 48Mi / 128Mi | 96Mi / 256Mi |
| Autoescalado | no | no | sí, 70 % de CPU |

Detalles del chart:

- **`image.tag`** lo escribe el pipeline con el hash corto del commit, y llega a la app como `APP_VERSION`.
- **Rolling update** con `maxUnavailable: 0`: nunca baja de las réplicas deseadas durante un despliegue.
- La anotación **`checksum/config`** reinicia los pods cuando cambia el ConfigMap.
- **Seguridad del pod:** `runAsNonRoot`, sistema de archivos de solo lectura, sin escalar privilegios y sin *capabilities*.

```bash
helm lint helm/catalogo -f helm/catalogo/values-prod.yaml
helm template catalogo helm/catalogo -f helm/catalogo/values-dev.yaml   # ver los manifiestos de dev
```

## 4. ArgoCD

ArgoCD se instala con Helm en el namespace `argocd` ([`argocd/instalacion-values.yaml`](argocd/instalacion-values.yaml)); revisa el repositorio cada 60 segundos.

```bash
helm repo add argo https://argoproj.github.io/argo-helm
helm upgrade --install argocd argo/argo-cd -n argocd --create-namespace -f argocd/instalacion-values.yaml

kubectl apply -f argocd/apps/            # registra catalogo-dev y catalogo-prod

# Interfaz web en http://localhost:8081 (usuario admin)
kubectl -n argocd get secret argocd-initial-admin-secret -o jsonpath='{.data.password}' | base64 -d
kubectl -n argocd port-forward svc/argocd-server 8081:80
```

Cada [Application](argocd/apps) apunta a este repositorio (rama `main`, ruta `helm/catalogo`) con su archivo de valores y despliega en su propio namespace (`catalogo-dev`, `catalogo-prod`). Tienen **sincronización automática** con:

- **`prune`**: borra del clúster lo que se quita del repositorio.
- **`selfHeal`**: revierte cualquier cambio hecho a mano con `kubectl`.

### Exposición con Cloudflare Tunnel

[`infra/cloudflared`](infra/cloudflared) despliega dos réplicas de `cloudflared` dentro del clúster, también administradas por ArgoCD (Application `cloudflared`). El conector abre una conexión **saliente** hacia Cloudflare, así que el clúster no necesita LoadBalancer, Ingress ni IP pública, y el tráfico llega con TLS gestionado por Cloudflare.

| Hostname público | Service interno |
|---|---|
| `catalogo.leostack.cloud` | `catalogo.catalogo-prod.svc.cluster.local:80` |
| `catalogo-dev.leostack.cloud` | `catalogo.catalogo-dev.svc.cluster.local:80` |
| `argocd.leostack.cloud` | `argocd-server.argocd.svc.cluster.local:80` |

El token del túnel no está en el repositorio: vive en un Secret creado una sola vez (`kubectl -n cloudflared create secret generic cloudflared-token --from-literal=token=<TOKEN>`).

## 5. Pipeline CI/CD · GitHub Actions

[`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml):

| Job | Cuándo | Qué hace |
|---|---|---|
| **Lint, build y pruebas** | Pull request y push a `main` | `npm ci`, oxlint, compilación, pruebas unitarias y e2e |
| **Construir y publicar imagen** | Push a `main` | `docker build` y push a `ghcr.io/leonardovalde/arsw-k8s-argocd:<commit>` y `:latest` |
| **Actualizar chart (GitOps)** | Después de publicar | Escribe el tag en `helm/catalogo/values.yaml` y hace commit en `main` |

Flujo completo de un cambio:

1. Commit en `main` → GitHub Actions prueba, construye y publica la imagen `:<commit>`.
2. El pipeline hace commit de `image.tag: "<commit>"` en el chart.
3. En menos de un minuto ArgoCD detecta el nuevo commit, ve que el chart cambió y sincroniza `catalogo-dev` y `catalogo-prod`.
4. Kubernetes hace *rolling update*; `/health` ya responde con la versión nueva.

```bash
curl https://catalogo.leostack.cloud/health
# {"status":"ok","version":"<commit>","entorno":"prod",...}
```

---

## Decisiones de arquitectura

- **GitOps *pull* en lugar de *push*.** El pipeline no necesita credenciales del clúster; solo escribe en Git. El estado deseado está versionado y es auditable.
- **Un chart, varios entornos.** El mismo chart se despliega en dev y prod; las diferencias viven en archivos de valores pequeños y explícitos.
- **La imagen se construye una vez.** El mismo tag se promueve a ambos entornos, así lo que se probó es exactamente lo que se despliega.
- **Cloudflare Tunnel en lugar de LoadBalancer.** Sin puertos abiertos ni IP pública en el clúster; el conector es un Deployment más, versionado y sincronizado por ArgoCD.
- **GitHub Container Registry.** Vive junto al código y se autentica con el `GITHUB_TOKEN` del workflow, sin llaves adicionales.

**Mejoras posibles:** promoción manual o por pull request a prod (hoy ambos entornos se actualizan juntos), webhook de GitHub hacia ArgoCD para no esperar el sondeo, *ApplicationSet* para generar las Applications por entorno y firma de imágenes.

## Tecnologías

Docker · Kubernetes (GKE) · Helm 3 · ArgoCD · Cloudflare Tunnel · GitHub Actions · GitHub Container Registry · NestJS 12 · Node.js 24 · Vitest
