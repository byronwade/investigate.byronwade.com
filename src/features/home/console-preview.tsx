import { Folder } from '@phosphor-icons/react/dist/csr/Folder';
import { MapTrifold } from '@phosphor-icons/react/dist/csr/MapTrifold';
import { SquaresFour } from '@phosphor-icons/react/dist/csr/SquaresFour';
import { Tray } from '@phosphor-icons/react/dist/csr/Tray';
import { Users } from '@phosphor-icons/react/dist/csr/Users';
import { getIncidents } from '#/features/console/data/incidents';
import { FieldMap, MapMarker } from '#/features/console/ui/field-map';

export function ConsolePreview() {
  const { pins, selectedId } = getIncidents();
  const selected = pins.find((pin) => pin.id === selectedId);
  return (
    <figure data-tone="dark" className="case-preview" aria-label="Investigation console preview">
      <figcaption className="flex items-center gap-2.5 px-3 py-3 text-[13px] text-[var(--marker)] sm:px-4">
        <img src="/favicon.svg" width={22} height={22} alt="" />
        <span>FBI Chicago</span>
        <span aria-hidden="true">/</span>
        <span className="font-medium text-[var(--ink)]">Incidents map</span>
        <span className="ml-auto font-mono text-[11px]">Example case</span>
      </figcaption>
      <div className="preview-content">
        <div
          aria-hidden="true"
          className="hidden flex-col gap-1 px-2 pt-3 text-[13px] text-[var(--body)] lg:flex"
        >
          <span className="px-2.5 pb-2 text-xs text-[var(--marker)]">Workspace</span>
          <span>
            <SquaresFour />
            Command center
          </span>
          <span>
            <Tray />
            Intake
          </span>
          <span>
            <Folder />
            Cases
          </span>
          <span className="bg-[var(--selected)]">
            <MapTrifold weight="fill" className="text-[var(--pointer)]" />
            Incidents
          </span>
          <span>
            <Users />
            People &amp; orgs
          </span>
        </div>
        <FieldMap>
          {pins.map(({ id, label }, index) => (
            <MapMarker key={id} index={index} label={label} selected={id === selectedId} />
          ))}
          {selected ? <span className="preview-caption">{selected.label}</span> : null}
        </FieldMap>
        <div className="preview-inspector">
          <div className="flex items-baseline justify-between gap-2 px-2 text-sm font-medium">
            Mapped incidents{' '}
            <span className="font-mono text-[11px] font-normal text-[var(--marker)]">
              {pins.length} pins
            </span>
          </div>
          <ol className="mt-3 space-y-1">
            {pins.map(({ id, label, when, coords }) => (
              <li key={id} data-selected={id === selectedId} className="rounded-md p-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[13px] font-medium">{label.split(' — ')[0]}</span>
                  <span className="shrink-0 font-mono text-[11px] text-[var(--marker)]">
                    {when === 'pending' ? 'Pending' : when}
                  </span>
                </div>
                {id === selectedId ? (
                  <>
                    <p className="mt-2 text-xs leading-5 text-[var(--body)]">
                      Badge access on the night of the award vote
                    </p>
                    <p className="mt-2 font-mono text-[11px] text-[var(--marker)]">{coords}</p>
                  </>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </figure>
  );
}
