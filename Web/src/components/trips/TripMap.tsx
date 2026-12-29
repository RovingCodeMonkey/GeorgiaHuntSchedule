import '../../map/setup';
import { ActionIcon, Box, Group, useComputedColorScheme } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconCar, IconEye, IconMaximize, IconMinimize } from '@tabler/icons-react';
import turfCircle from '@turf/circle';
import type { Feature, FeatureCollection, Polygon } from 'geojson';
import { useEffect, useMemo, useRef, useState, type JSX, type MouseEventHandler } from 'react';
import MapGL, { Layer, Marker, NavigationControl, ScaleControl, Source, type MapRef } from 'react-map-gl/maplibre';
import type { PublicLandDto } from '../../api/client';
import { mapStyleFor } from '../../map/basemaps';
import { colorFor } from '../../map/layers';
import { useBasemapFallback } from '../../map/useBasemapFallback';
import { tripBounds } from '../../trips/bounds';
import { isPastTime, parkedVehicles, statusFor } from '../../trips/core/checkIn';
import { lastPhones } from '../../trips/core/late';
import {
  forEveryone,
  isStay,
  namesOf,
  pinName,
  planOn,
  type TripDto,
  type TripPersonDto,
  type TripPlanDto,
} from '../../trips/core/plan';
import { BasemapSwitch } from '../map/BasemapSwitch';
import { UserAvatar } from '../UserAvatar';
import { PinIcon } from './pinIcons';
import classes from './TripMap.module.css';

/** Closer than this, spots show as pins with names; farther out they shrink to dots so camps stay readable. */
const SPOT_ZOOM = 12;

/** The pins and general areas shown: on the day picked, or all of them. */
function shownPins(trip: TripDto, day: string | null): TripPlanDto[] {
  return trip.plans.filter((p) => p.spot !== null && (day === null || planOn(trip, p, day)));
}

/**
 * A trip on a map: the outline of each area a hunt or pin of it is in (drawn in its type's colour, as on the search
 * map), and its pins in ink, since colours already mean area types. A filled pin is where someone sleeps, an
 * outlined one where they'll be; someone's own pin is smaller with their name under it. A general area is a dashed
 * circle with its badge on the rim, never in the middle. While the trip is on, the faces of the people who said they are
 * at a pin sit on it, and vehicles are square badges, so none is taken for a pin. A red dot is where the phone of someone
 * 3 hours overdue was. The base-map switch and full screen are the area map's.
 * Lazy-loaded: MapLibre is large.
 */
export default function TripMap({
  trip,
  lands,
  me,
  day,
  now = null,
  onPin,
  expanded = false,
  onToggleExpand,
}: {
  readonly trip: TripDto;
  readonly lands: readonly PublicLandDto[];
  readonly me: string;
  readonly day: string | null;
  /** The time while the trip is on, to show who and which vehicles are where; null leaves them out. */
  readonly now?: Date | null;
  readonly onPin: (plan: TripPlanDto) => void;
  readonly expanded?: boolean;
  readonly onToggleExpand?: MouseEventHandler<HTMLButtonElement>;
}): JSX.Element {
  const mapRef = useRef<MapRef>(null);
  const isWide = useMediaQuery('(min-width: 62em)', true, { getInitialValueInEffect: false });
  const scheme = useComputedColorScheme('light');
  const { basemap, onError, resetFallback } = useBasemapFallback(mapRef, { drawAnyway: true });
  const [idle, setIdle] = useState(false);
  const [zoom, setZoom] = useState(10);
  useEffect(() => {
    mapRef.current?.resize();
  }, [expanded]);

  const bounds = useMemo(() => tripBounds(trip, lands), [trip, lands]);
  const pins = useMemo(() => shownPins(trip, day), [trip, day]);
  const outlines = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: lands.flatMap((land) =>
        land.outline.map((geometry) => ({
          type: 'Feature' as const,
          properties: { color: colorFor(land.locationType) },
          geometry,
        })),
      ),
    }),
    [lands],
  );
  const circles = useMemo<FeatureCollection<Polygon>>(
    () => ({
      type: 'FeatureCollection',
      features: pins
        .filter((p) => p.spot?.radius_m != null)
        .map((p): Feature<Polygon> =>
          turfCircle([p.spot?.lon ?? 0, p.spot?.lat ?? 0], (p.spot?.radius_m ?? 0) / 1000, {
            units: 'kilometers',
            steps: 72,
            properties: { id: p.id },
          }),
        ),
    }),
    [pins],
  );

  // Who said they are at a pin, but nobody whose time has passed: they may not be there any more.
  const facesAt = (planId: number): TripPersonDto['user'][] =>
    now === null
      ? []
      : trip.people
          .filter((p) => {
            const s = statusFor(trip, p.user.id);
            return s?.state === 'arrived' && s.place?.item_id === planId && !isPastTime(s, now);
          })
          .map((p) => p.user);
  const vehicles = now === null ? [] : parkedVehicles(trip, me);
  const vehiclesAt = (planId: number): string | null => vehicles.find((v) => v.planId === planId)?.label ?? null;
  const sightings =
    now === null
      ? []
      : trip.now.flatMap((s) =>
          (s.late?.search?.sightings ?? []).flatMap((sg) => (sg.spot ? [{ ...sg, spot: sg.spot }] : [])),
        );
  const pinned = new Set(pins.map((p) => p.id));
  // In the answer only once its person is 3 hours overdue, and only for the others.
  const phones = lastPhones(trip, now ?? new Date());
  // One that comes while the map is open is brought into view: the page says it is on the map.
  const phonesKnown = useRef(phones.length);
  useEffect(() => {
    if (phones.length > phonesKnown.current && bounds) {
      mapRef.current?.fitBounds(bounds, { padding: 40, maxZoom: 14, duration: 0 });
    }
    phonesKnown.current = phones.length;
  }, [phones.length, bounds]);

  // An area with no outline still shows where it is.
  const bare = lands.filter((l) => l.outline.length === 0 && l.point);

  return (
    <Box
      className={classes.root}
      data-map-idle={idle ? 'true' : 'false'}
      data-trip-pins={pins.length}
      data-trip-areas={lands.length}
      data-trip-vehicles={vehicles.length}
      data-trip-phones={phones.length}
      data-trip-sightings={sightings.length}
    >
      <MapGL
        ref={mapRef}
        initialViewState={
          bounds
            ? { bounds, fitBoundsOptions: { padding: 40, maxZoom: 14 } }
            : { longitude: -83.4, latitude: 32.7, zoom: 6.3 }
        }
        mapStyle={mapStyleFor(basemap, scheme)}
        style={{ width: '100%', height: '100%' }}
        attributionControl={{ compact: !isWide }}
        onIdle={() => {
          setIdle(true);
        }}
        onResize={() => {
          setIdle(false);
        }}
        onZoomEnd={(e) => {
          setZoom(e.viewState.zoom);
        }}
        onLoad={(e) => {
          setZoom(e.target.getZoom());
        }}
        onError={onError}
      >
        <NavigationControl position="top-right" showCompass={false} />
        <ScaleControl position="bottom-right" unit="imperial" />
        <Source id="trip-areas" type="geojson" data={outlines}>
          <Layer id="trip-areas-fill" type="fill" paint={{ 'fill-color': ['get', 'color'], 'fill-opacity': 0.12 }} />
          <Layer id="trip-areas-line" type="line" paint={{ 'line-color': ['get', 'color'], 'line-width': 2 }} />
        </Source>
        <Source id="trip-circles" type="geojson" data={circles}>
          <Layer
            id="trip-circles-fill"
            type="fill"
            paint={{ 'fill-color': scheme === 'dark' ? '#ffffff' : '#1a1b1e', 'fill-opacity': 0.06 }}
          />
          <Layer
            id="trip-circles-line"
            type="line"
            paint={{
              'line-color': scheme === 'dark' ? '#ffffff' : '#1a1b1e',
              'line-width': 2,
              'line-dasharray': [2, 1.5],
            }}
          />
        </Source>
        {bare.map((land) => (
          <Marker key={land.id} longitude={land.point?.lon ?? 0} latitude={land.point?.lat ?? 0}>
            <span
              className={classes.landDot}
              style={{ background: colorFor(land.locationType) }}
              role="img"
              aria-label={land.name}
            />
          </Marker>
        ))}
        {pins.map((plan) => {
          const spot = plan.spot;
          if (!spot) return null;
          const radius = spot.radius_m;
          // A general area's badge sits on the circle's top edge: the middle would read as the spot.
          const lat = radius !== null ? spot.lat + radius / 111_320 : spot.lat;
          const own = !forEveryone(plan);
          const far = zoom < SPOT_ZOOM && !isStay(plan);
          const name = pinName(plan);
          const people = own ? namesOf(plan.people, trip.people, me) : '';
          const here = facesAt(plan.id);
          const parked = plan.kind === 'parking' ? vehiclesAt(plan.id) : null;
          const label = [
            own && people ? `${name}, ${people}` : name,
            ...(here.length > 0 ? [`here now: ${here.map((p) => p.name).join(', ')}`] : []),
            ...(parked ? [parked] : []),
          ].join(', ');
          return (
            <Marker
              key={plan.id}
              longitude={spot.lon}
              latitude={lat}
              anchor={far && !parked && here.length === 0 ? 'center' : 'top'}
            >
              <button
                type="button"
                className={classes.pinButton}
                aria-label={label}
                onClick={(e) => {
                  e.stopPropagation();
                  onPin(plan);
                }}
              >
                {parked ? (
                  <span className={classes.vehicle} aria-hidden>
                    <IconCar size={18} />
                  </span>
                ) : far && here.length === 0 ? (
                  <span className={classes.dot} aria-hidden />
                ) : (
                  <>
                    <span
                      className={`${classes.pin} ${isStay(plan) ? classes.sleep : classes.be} ${own ? classes.own : ''}`}
                      aria-hidden
                    >
                      <PinIcon kind={plan.kind} size={own ? 13 : 16} />
                    </span>
                    {own && people && (
                      <span className={classes.pinName} aria-hidden>
                        {people}
                      </span>
                    )}
                  </>
                )}
                {here.length > 0 && (
                  <span className={classes.faces} aria-hidden>
                    {here.slice(0, 3).map((p) => (
                      <UserAvatar key={p.id} name={p.name} image={p.image} size={20} />
                    ))}
                    {here.length > 3 && <span className={classes.more}>+{here.length - 3}</span>}
                  </span>
                )}
              </button>
            </Marker>
          );
        })}
        {vehicles
          // At a parking pin on show, the pin itself is the badge.
          .filter((v) => v.planId === null || !v.parking || !pinned.has(v.planId))
          .map((v) => (
            <Marker key={v.key} longitude={v.lon} latitude={v.lat} anchor="bottom">
              <span className={classes.vehicle} role="img" aria-label={v.label}>
                <IconCar size={18} aria-hidden />
              </span>
            </Marker>
          ))}
        {/* On every day: someone is looking for them. */}
        {phones.map((p) => (
          <Marker key={`phone-${p.id}`} longitude={p.lon} latitude={p.lat} anchor="top" offset={[0, -10]}>
            <span className={classes.phone} role="img" aria-label={p.label}>
              <span className={classes.phoneDot} />
              <span className={classes.phoneName}>{p.label}</span>
            </span>
          </Marker>
        ))}
        {sightings.map((sg) => (
          <Marker key={`sighting-${sg.id}`} longitude={sg.spot.lon} latitude={sg.spot.lat} anchor="center">
            <span
              className={classes.vehicle}
              role="img"
              aria-label={`Sighting by ${sg.who || 'another hunter'}${sg.place_words ? ` at ${sg.place_words}` : ''}`}
            >
              <IconEye size={16} aria-hidden />
            </span>
          </Marker>
        ))}
      </MapGL>
      <Group className={classes.topLeft} gap={6} align="center">
        <BasemapSwitch value={basemap} onSelect={resetFallback} />
        {onToggleExpand && (
          <ActionIcon
            variant="default"
            size={isWide ? 'md' : 44}
            aria-label={expanded ? 'Exit full-screen map' : 'Expand map'}
            data-map-expand
            onClick={onToggleExpand}
          >
            {expanded ? <IconMinimize size={16} /> : <IconMaximize size={16} />}
          </ActionIcon>
        )}
      </Group>
    </Box>
  );
}
