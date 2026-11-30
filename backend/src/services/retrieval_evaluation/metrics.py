"""Pure-Python objective constraint checks and latency percentiles for retrieval evaluation.

Evaluates listings returned by ``HybridSearchService.search`` against each query's
expected constraints (price, area, rooms, property type, location, feature flags)
without external dependencies or synthetic user interactions.
"""

from __future__ import annotations

import math
import re
import unicodedata
from typing import Any, Dict, Optional, Sequence, Tuple

PROPERTY_TYPE_GROUPS: Dict[str, Tuple[str, ...]] = {
    "căn hộ": ("căn hộ", "căn hộ chung cư"),
    "nhà đất": (
        "nhà đất",
        "nhà riêng",
        "nhà mặt phố",
        "nhà biệt thự, liền kề",
        "shophouse, nhà phố thương mại",
    ),
}

ADMIN_PREFIX_PATTERN = re.compile(r"^(?:phuong|xa|quan|huyen|thi xa|thanh pho|tp)\s+")

NEAR_FEATURE_CATEGORIES: Dict[str, Tuple[str, ...]] = {
    "near_metro": ("metro",),
    "near_bus": ("bus_stop",),
    "near_school": ("school", "college_university"),
    "near_hospital": ("hospital",),
    "near_mall": ("mall", "supermarket"),
    "near_market": ("market",),
    "near_park": ("park",),
}

FEATURE_TEXT_ALIASES: Dict[str, Tuple[str, ...]] = {
    "pool": ("ho boi", "be boi", "pool"),
    "gym": ("phong gym", "gym", "phong tap"),
    "park": ("cong vien", "khuon vien", "cay xanh"),
    "bbq": ("bbq", "khu nuong"),
    "kids_playground": ("khu vui choi", "san choi tre em", "tre em"),
    "sports_court": ("san the thao", "tennis", "pickleball", "cau long", "bong ro"),
    "security_24h": ("an ninh 24", "bao ve 24", "camera an ninh", "an ninh tuyet doi", "khu compound"),
    "reception": ("le tan", "reception", "sanh don"),
    "elevator": ("thang may",),
    "parking": ("bai dau xe", "bai do xe", "ham xe", "cho dau xe", "cho de xe", "parking"),
    "near_metro": ("metro", "ga metro", "tau dien"),
    "near_bus": ("xe buyt", "ben xe", "tram buyt"),
    "near_highway": ("cao toc", "vanh dai", "quoc lo", "xa lo"),
    "near_school": ("truong hoc", "truong tieu hoc", "truong thcs", "truong thpt", "truong quoc te", "dai hoc", "mam non"),
    "near_hospital": ("benh vien", "phong kham", "y te"),
    "near_mall": ("trung tam thuong mai", "tttm", "sieu thi", "vincom", "aeon", "emart", "gigamall", "lotte", "mega market"),
    "near_market": ("cho ", "gan cho", "cho dan sinh", "cho truyen thong"),
    "near_park": ("cong vien",),
    "river_view": ("view song", "ven song", "huong song", "mat song", "nhin song"),
    "park_view": ("view cong vien", "view cay xanh", "nhin cong vien"),
    "city_view": ("view thanh pho", "view trung tam", "city view", "view landmark"),
    "balcony": ("ban cong", "lo gia", "logia"),
    "garden": ("san vuon", "co vuon", "vuon cay"),
    "garage": ("gara", "garage", "ham de xe", "dau o to", "do o to", "xe hoi vao nha", "dau xe hoi"),
    "terrace": ("san thuong", "terrace", "tum"),
}


def normalize_text(value: Optional[str]) -> str:
    """Fold Vietnamese accents, lowercase, and collapse whitespace.

    Args:
        value: Raw string or None.

    Returns:
        Accent-stripped, lowercased string with single spaces.
    """
    if not value:
        return ""
    normalized = unicodedata.normalize("NFKD", str(value))
    ascii_text = "".join(character for character in normalized if not unicodedata.combining(character))
    ascii_text = ascii_text.lower().replace("đ", "d")
    return re.sub(r"\s+", " ", ascii_text).strip()


def strip_admin_prefix(place_name: str) -> str:
    """Remove leading Vietnamese administrative prefixes such as 'Phường' or 'Quận'.

    Args:
        place_name: Place name in Vietnamese.

    Returns:
        Normalized core place name without the administrative prefix.
    """
    return ADMIN_PREFIX_PATTERN.sub("", normalize_text(place_name)).strip()


def to_float(value: Any) -> Optional[float]:
    """Parse a numeric listing attribute safely.

    Args:
        value: Raw attribute value (float, int, numeric string, or None).

    Returns:
        Parsed finite float, or None if missing or non-numeric.
    """
    if value is None or isinstance(value, bool):
        return None
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    return parsed if math.isfinite(parsed) else None


def percentile(values: Sequence[float], percent: float) -> float:
    """Compute a linear-interpolated percentile over a numeric sequence.

    Args:
        values: Numeric observations (e.g. latencies in milliseconds).
        percent: Target percentile in [0, 100].

    Returns:
        Interpolated percentile value, or 0.0 for an empty sequence.
    """
    if not values:
        return 0.0
    ordered = sorted(float(value) for value in values)
    if len(ordered) == 1:
        return ordered[0]
    position = (len(ordered) - 1) * (percent / 100.0)
    lower_index = math.floor(position)
    upper_index = math.ceil(position)
    if lower_index == upper_index:
        return ordered[lower_index]
    weight = position - lower_index
    return ordered[lower_index] * (1.0 - weight) + ordered[upper_index] * weight


def expand_expected_property_types(expected_types: Sequence[str]) -> set[str]:
    """Expand property-type group names ('Căn hộ', 'Nhà đất') into normalized listing types.

    Args:
        expected_types: Group names or exact Vietnamese property types.

    Returns:
        Set of normalized acceptable property types.
    """
    expanded: set[str] = set()
    for raw_type in expected_types:
        cleaned = str(raw_type).strip().lower()
        members = PROPERTY_TYPE_GROUPS.get(cleaned, (cleaned,))
        for member in members:
            expanded.add(normalize_text(member))
    return expanded


def _has_amenity_evidence(listing: Dict[str, Any], categories: Tuple[str, ...]) -> bool:
    """Check whether SQL amenity_evidence or Neo4j graph_evidence confirms a nearby amenity."""
    category_set = {category.lower() for category in categories}
    evidence_entries: list[dict] = []
    if isinstance(listing.get("amenity_evidence"), list):
        evidence_entries.extend(entry for entry in listing["amenity_evidence"] if isinstance(entry, dict))
    graph_evidence = listing.get("graph_evidence")
    if isinstance(graph_evidence, dict) and isinstance(graph_evidence.get("amenities"), list):
        evidence_entries.extend(entry for entry in graph_evidence["amenities"] if isinstance(entry, dict))

    for entry in evidence_entries:
        category = str(entry.get("category") or "").lower()
        if category not in category_set:
            continue
        if entry.get("within_threshold") is True:
            return True
        distance = to_float(entry.get("driving_distance_km"))
        threshold = to_float(entry.get("threshold_km"))
        if distance is not None and threshold is not None and distance <= threshold:
            return True
    return False


def listing_has_feature(listing: Dict[str, Any], feature_flag: str, normalized_body: Optional[str] = None) -> bool:
    """Check whether a listing satisfies a feature or nearby-amenity requirement.

    Evaluates in order:
    1. Explicit boolean column on the listing (if populated).
    2. Measured OSM/Neo4j distance evidence (``amenity_evidence`` / ``graph_evidence``) for ``near_*`` flags.
    3. Vietnamese keyword match in ``title`` + ``description`` for interior/building amenities.

    Args:
        listing: Listing dict returned by ``HybridSearchService.search``.
        feature_flag: Canonical feature key (e.g. 'pool', 'near_school', 'terrace').
        normalized_body: Optional pre-normalized ``title + description`` text.

    Returns:
        True when any of the three evidence sources confirms the feature.
    """
    if bool(listing.get(feature_flag)):
        return True
    categories = NEAR_FEATURE_CATEGORIES.get(feature_flag)
    if categories and _has_amenity_evidence(listing, categories):
        return True
    aliases = FEATURE_TEXT_ALIASES.get(feature_flag)
    if not aliases:
        return False
    haystack = normalized_body if normalized_body is not None else normalize_text(
        f"{listing.get('title') or ''} {listing.get('description') or ''}"
    )
    padded = f" {haystack} "
    return any(alias in padded for alias in aliases)


def check_listing_constraints(
    listing: Dict[str, Any],
    constraints: Dict[str, Any],
) -> Dict[str, bool]:
    """Evaluate objective constraints from a query spec against one returned listing.

    Args:
        listing: One listing dictionary from ``HybridSearchService.search`` results.
        constraints: Expected constraint dictionary from ``queries.json``.

    Returns:
        Mapping from each active constraint group name (``price``, ``area``, ``bedrooms``,
        ``bathrooms``, ``property_type``, ``location``, ``features``) to True/False.
    """
    checks: Dict[str, bool] = {}

    if "min_price" in constraints or "max_price" in constraints:
        price = to_float(listing.get("price_range"))
        if price is None:
            checks["price"] = False
        else:
            min_price = to_float(constraints.get("min_price"))
            max_price = to_float(constraints.get("max_price"))
            checks["price"] = (min_price is None or price >= min_price) and (max_price is None or price <= max_price)

    if "min_area" in constraints or "max_area" in constraints:
        area = to_float(listing.get("area"))
        if area is None:
            checks["area"] = False
        else:
            min_area = to_float(constraints.get("min_area"))
            max_area = to_float(constraints.get("max_area"))
            checks["area"] = (min_area is None or area >= min_area) and (max_area is None or area <= max_area)

    if "min_bedrooms" in constraints:
        bedrooms = to_float(listing.get("bedrooms"))
        min_bedrooms = to_float(constraints.get("min_bedrooms"))
        checks["bedrooms"] = bedrooms is not None and min_bedrooms is not None and bedrooms >= min_bedrooms

    if "min_bathrooms" in constraints:
        bathrooms = to_float(listing.get("bathrooms"))
        min_bathrooms = to_float(constraints.get("min_bathrooms"))
        checks["bathrooms"] = bathrooms is not None and min_bathrooms is not None and bathrooms >= min_bathrooms

    if constraints.get("property_types"):
        allowed = expand_expected_property_types(constraints["property_types"])
        actual = normalize_text(listing.get("property_type"))
        checks["property_type"] = bool(actual) and actual in allowed

    if constraints.get("locations"):
        location_haystack = " ".join(
            normalize_text(listing.get(field))
            for field in ("district", "former_admin_area", "address", "old_address")
            if listing.get(field)
        )
        expected_locations = [strip_admin_prefix(place) for place in constraints["locations"] if place]
        checks["location"] = any(place and place in location_haystack for place in expected_locations)

    if constraints.get("required_features"):
        required_features = [str(flag) for flag in constraints["required_features"]]
        normalized_body = normalize_text(f"{listing.get('title') or ''} {listing.get('description') or ''}")
        checks["features"] = all(
            listing_has_feature(listing, flag, normalized_body=normalized_body) for flag in required_features
        )

    return checks


def constraint_match_at_k(
    listings: Sequence[Dict[str, Any]],
    constraints: Dict[str, Any],
    cutoff: int,
) -> Tuple[Optional[float], Dict[str, float]]:
    """Compute exact and per-constraint satisfaction rates over the top-K listings.

    Args:
        listings: Ranked listings returned by ``HybridSearchService.search``.
        constraints: Expected constraint dictionary for the query.
        cutoff: Cutoff K.

    Returns:
        Tuple of ``(exact_match_rate, per_constraint_rates)``. ``exact_match_rate`` is
        None when ``constraints`` has no objective checks.
    """
    if not constraints:
        return None, {}
    top_listings = listings[:cutoff]
    if not top_listings:
        sample_keys = check_listing_constraints({}, constraints).keys()
        return 0.0, {key: 0.0 for key in sample_keys}

    per_listing_checks = [check_listing_constraints(listing, constraints) for listing in top_listings]
    active_keys = list(per_listing_checks[0].keys())
    if not active_keys:
        return None, {}

    exact_hits = sum(1 for item_checks in per_listing_checks if all(item_checks.values()))
    exact_rate = exact_hits / len(top_listings)
    per_constraint_rates = {
        key: sum(1 for item_checks in per_listing_checks if item_checks[key]) / len(top_listings)
        for key in active_keys
    }
    return exact_rate, per_constraint_rates


def ranking_metrics_at_k(
    listings: Sequence[Dict[str, Any]],
    constraints: Dict[str, Any],
    cutoff: int = 10,
) -> Tuple[Optional[float], Optional[float]]:
    """Compute continuous-relevance nDCG@K and exact-match MRR@K for one query.

    Each returned listing at rank ``i`` receives continuous relevance
    ``r_i = matched_constraints / total_constraints`` in ``[0, 1]``. Because every
    benchmark query is verified to have at least ``cutoff`` exact matches in the
    catalog, the ideal list has ``r_i = 1.0`` at every position ``1..cutoff``.
    MRR@K uses the first exact-matching listing (``r_i == 1.0``) within top-K.

    Args:
        listings: Ranked listings returned by ``HybridSearchService.search``.
        constraints: Expected constraint dictionary for the query.
        cutoff: Cutoff K (default 10).

    Returns:
        Tuple ``(ndcg_at_k, mrr_at_k)``, or ``(None, None)`` when ``constraints`` has
        no objective checks.
    """
    if not constraints or cutoff <= 0:
        return None, None
    sample_keys = check_listing_constraints({}, constraints).keys()
    if not sample_keys:
        return None, None
    top_listings = listings[:cutoff]
    if not top_listings:
        return 0.0, 0.0

    ideal_dcg = sum(1.0 / math.log2(rank_index + 1) for rank_index in range(1, cutoff + 1))
    dcg = 0.0
    reciprocal_rank = 0.0

    for rank_index, listing in enumerate(top_listings, start=1):
        checks = check_listing_constraints(listing, constraints)
        total_constraints = len(checks)
        matched_constraints = sum(1 for passed in checks.values() if passed)
        relevance = matched_constraints / total_constraints if total_constraints > 0 else 0.0
        dcg += relevance / math.log2(rank_index + 1)
        if reciprocal_rank == 0.0 and matched_constraints == total_constraints and total_constraints > 0:
            reciprocal_rank = 1.0 / rank_index

    return (dcg / ideal_dcg if ideal_dcg > 0.0 else 0.0), reciprocal_rank
