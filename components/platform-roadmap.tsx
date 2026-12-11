import { LockKeyhole, ShoppingBag, Store } from "lucide-react";
import { platformGroups, platformTargets } from "@/lib/platform-targets";

export function PlatformRoadmap() {
  return <section className="panel platform-roadmap" id="platform-hedefleri" aria-labelledby="platform-roadmap-title" tabIndex={-1}>
    <div className="panel-head">
      <div><h2 id="platform-roadmap-title">Platform hedefleri</h2><p>Çok kanallı ticari ürünün kapsamı. Her pazar ve veri türü ayrı doğrulanacak.</p></div>
      <span className="badge badge-neutral">{platformTargets.length} hedef</span>
    </div>
    <div className="platform-roadmap-body">
      <p className="platform-roadmap-note"><LockKeyhole size={16} aria-hidden="true" /><span><strong>Canlı bağlantı yok.</strong> Trendyol TR sentetik aşamada; gerçek satıcı kabulü bekliyor. Bu liste mağaza bağlamaz ve veri alımını açmaz.</span></p>
      {platformGroups.map(({ id, label }) => {
        const Icon = id === "marketplace" ? ShoppingBag : Store;
        return <div className="platform-roadmap-group" key={id}>
          <h3 id={`platform-group-${id}`}><Icon size={16} aria-hidden="true" />{label}</h3>
          <ul className="platform-roadmap-list" role="list" aria-labelledby={`platform-group-${id}`}>
            {platformTargets.filter(({ group }) => group === id).map(({ id, label, stage, scope, nextCheck }) => {
              const pilot = stage === "synthetic-pilot";
              return <li key={id} className={pilot ? "platform-roadmap-card platform-roadmap-pilot" : "platform-roadmap-card"}>
                <div className="platform-roadmap-card-head"><h4>{label}</h4><span className={`badge ${pilot ? "badge-amber" : "badge-neutral"}`}>{pilot ? "Sentetik pilot" : "Planlandı"}</span></div>
                <p className="platform-roadmap-scope">{scope}</p>
                <p>{nextCheck}</p>
              </li>;
            })}
          </ul>
        </div>;
      })}
    </div>
  </section>;
}
