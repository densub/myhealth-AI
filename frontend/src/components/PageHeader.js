import React from 'react';

export default function PageHeader({ eyebrow, title, description, meta = [], actions = null }) {
  return (
    <div className="page-header mb-10">
      <div className="page-header-main">
        <div>
          {eyebrow ? <p className="page-eyebrow">{eyebrow}</p> : null}
          <h2 className="page-title">{title}</h2>
          {description ? <p className="page-description">{description}</p> : null}
        </div>
        {actions ? <div className="page-header-actions">{actions}</div> : null}
      </div>
      {meta.length > 0 ? (
        <div className="mt-5 flex flex-wrap gap-2.5">
          {meta.map((item) => (
            <span key={item} className="meta-chip">
              {item}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
