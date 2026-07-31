"""
Tests for the C2PCT API endpoints.

Coverage per Guidelines.md:
  - Status 200 / 201 (happy path)
  - Status 404       (resource not found)
  - Status 409       (conflict — session already completed)
  - Status 422       (unprocessable entity — Pydantic validation failure)
"""

import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient


# ═══════════════════════════════════════════════════════════════════════════════
# POST /api/sessions
# ═══════════════════════════════════════════════════════════════════════════════

class TestCreateSession:

    def test_create_session_returns_201(self, client: TestClient) -> None:
        """A POST with no body should return 201 with a valid UUID session_id."""
        response = client.post("/api/sessions")
        assert response.status_code == 201

        body = response.json()
        assert "session_id" in body
        assert "created_at" in body
        # Validate that session_id is a valid UUID
        uuid.UUID(body["session_id"])  # raises ValueError if invalid

    def test_create_session_is_unique(self, client: TestClient) -> None:
        """Two successive POSTs should produce two distinct session_ids."""
        r1 = client.post("/api/sessions")
        r2 = client.post("/api/sessions")
        assert r1.json()["session_id"] != r2.json()["session_id"]

    def test_create_session_created_at_is_recent(self, client: TestClient) -> None:
        """The created_at timestamp should be close to now."""
        response = client.post("/api/sessions")
        raw = response.json()["created_at"]
        created_at = datetime.fromisoformat(raw)
        # Normalise to UTC-aware so comparison works regardless of SQLite vs PG
        if created_at.tzinfo is None:
            from datetime import timezone as tz
            created_at = created_at.replace(tzinfo=tz.utc)
        now = datetime.now(timezone.utc)
        diff = abs((now - created_at).total_seconds())
        assert diff < 10, f"created_at is {diff}s away from now — unexpected."


# ═══════════════════════════════════════════════════════════════════════════════
# GET /api/cards
# ═══════════════════════════════════════════════════════════════════════════════

class TestGetCards:

    def test_get_cards_returns_200_empty(self, client: TestClient) -> None:
        """GET /api/cards should return 200 even when the table is empty."""
        response = client.get("/api/cards")
        assert response.status_code == 200
        body = response.json()
        assert body["problem_focused"] == []
        assert body["solution_focused"] == []
        assert body["continuous_development"] == []

    def test_get_cards_returns_seeded_data(
        self, client: TestClient, seeded_cards
    ) -> None:
        """With seeded cards, each phase list should contain the right cards."""
        response = client.get("/api/cards")
        assert response.status_code == 200

        body = response.json()
        assert len(body["problem_focused"]) == 1
        assert len(body["solution_focused"]) == 1
        assert len(body["continuous_development"]) == 1

    def test_get_cards_phase_field_values(
        self, client: TestClient, seeded_cards
    ) -> None:
        """Each card object must have the correct phase string value."""
        body = client.get("/api/cards").json()
        pf_card = body["problem_focused"][0]
        assert pf_card["phase"] == "problem_focused"
        assert "question_text" in pf_card
        assert "id" in pf_card

    def test_get_cards_sorted_by_order(
        self, client: TestClient, db
    ) -> None:
        """Cards within a phase must be ordered by order_in_phase ascending."""
        from app.db.models import Card, CardPhase

        extra = Card(
            phase=CardPhase.PROBLEM_FOCUSED,
            order_in_phase=1,
            question_text="Second problem card",
        )
        first = Card(
            phase=CardPhase.PROBLEM_FOCUSED,
            order_in_phase=0,
            question_text="First problem card",
        )
        db.add_all([extra, first])
        db.commit()

        body = client.get("/api/cards").json()
        pf = body["problem_focused"]
        assert pf[0]["order_in_phase"] < pf[1]["order_in_phase"]


# ═══════════════════════════════════════════════════════════════════════════════
# POST /api/sessions/{session_id}/complete
# ═══════════════════════════════════════════════════════════════════════════════

def _make_interaction(card_id: str) -> dict:
    """Helper: build a valid CardInteraction payload dict."""
    return {
        "card_id": card_id,
        "phase": "problem_focused",
        "rating": "like",
        "action_taken": "next_step",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "time_spent_seconds": 30,
    }


class TestCompleteSession:

    def _create_session(self, client: TestClient) -> str:
        return client.post("/api/sessions").json()["session_id"]

    def test_complete_session_returns_200(
        self, client: TestClient, seeded_cards
    ) -> None:
        """Happy path: completing a fresh session should return 200."""
        session_id = self._create_session(client)
        card_id = str(seeded_cards[0].id)

        payload = {"interactions": [_make_interaction(card_id)]}
        response = client.post(f"/api/sessions/{session_id}/complete", json=payload)

        assert response.status_code == 200
        body = response.json()
        assert body["session_id"] == session_id
        assert body["interaction_count"] == 1
        assert "completed_at" in body

    def test_complete_session_404_unknown_id(self, client: TestClient) -> None:
        """Submitting to a non-existent session_id must return 404."""
        fake_id = str(uuid.uuid4())
        payload = {"interactions": [_make_interaction(str(uuid.uuid4()))]}
        response = client.post(f"/api/sessions/{fake_id}/complete", json=payload)
        assert response.status_code == 404

    def test_complete_session_409_already_completed(
        self, client: TestClient, seeded_cards
    ) -> None:
        """Completing a session twice must return 409 Conflict."""
        session_id = self._create_session(client)
        card_id = str(seeded_cards[0].id)
        payload = {"interactions": [_make_interaction(card_id)]}

        r1 = client.post(f"/api/sessions/{session_id}/complete", json=payload)
        assert r1.status_code == 200

        r2 = client.post(f"/api/sessions/{session_id}/complete", json=payload)
        assert r2.status_code == 409

    def test_complete_session_422_empty_interactions(
        self, client: TestClient
    ) -> None:
        """Sending an empty interactions list must fail Pydantic validation (422)."""
        session_id = self._create_session(client)
        payload = {"interactions": []}
        response = client.post(f"/api/sessions/{session_id}/complete", json=payload)
        assert response.status_code == 422

    def test_complete_session_422_negative_time(
        self, client: TestClient
    ) -> None:
        """Negative time_spent_seconds must fail Pydantic validation (422)."""
        session_id = self._create_session(client)
        bad_interaction = _make_interaction(str(uuid.uuid4()))
        bad_interaction["time_spent_seconds"] = -5
        payload = {"interactions": [bad_interaction]}
        response = client.post(f"/api/sessions/{session_id}/complete", json=payload)
        assert response.status_code == 422

    def test_complete_session_422_invalid_rating(
        self, client: TestClient
    ) -> None:
        """An invalid rating value must fail Pydantic validation (422)."""
        session_id = self._create_session(client)
        bad_interaction = _make_interaction(str(uuid.uuid4()))
        bad_interaction["rating"] = "meh"  # not in RatingEnum
        payload = {"interactions": [bad_interaction]}
        response = client.post(f"/api/sessions/{session_id}/complete", json=payload)
        assert response.status_code == 422

    def test_complete_session_422_missing_required_field(
        self, client: TestClient
    ) -> None:
        """Missing a required field (action_taken) must return 422."""
        session_id = self._create_session(client)
        bad_interaction = _make_interaction(str(uuid.uuid4()))
        del bad_interaction["action_taken"]
        payload = {"interactions": [bad_interaction]}
        response = client.post(f"/api/sessions/{session_id}/complete", json=payload)
        assert response.status_code == 422

# ═══════════════════════════════════════════════════════════════════════════════
# POST /api/sessions/{session_id}/coach
# ═══════════════════════════════════════════════════════════════════════════════

class TestCoachAPI:

    def _create_session(self, client: TestClient) -> str:
        return client.post("/api/sessions").json()["session_id"]

    def test_coach_returns_200_and_feedback(self, client: TestClient, seeded_cards) -> None:
        """Happy path: submitting an interaction to coach should return AI feedback."""
        session_id = self._create_session(client)
        card_id = str(seeded_cards[0].id)
        
        interaction = _make_interaction(card_id)
        interaction["user_answer"] = "This is a detailed answer over ten words to test the AI feedback."
        
        payload = {"interaction": interaction}
        response = client.post(f"/api/sessions/{session_id}/coach", json=payload)
        
        assert response.status_code == 200
        body = response.json()
        assert "ai_feedback" in body
        assert type(body["ai_feedback"]) == str
        assert len(body["ai_feedback"]) > 0

    def test_coach_404_unknown_id(self, client: TestClient) -> None:
        fake_id = str(uuid.uuid4())
        payload = {"interaction": _make_interaction(str(uuid.uuid4()))}
        response = client.post(f"/api/sessions/{fake_id}/coach", json=payload)
        assert response.status_code == 404

