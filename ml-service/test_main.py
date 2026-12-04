"""Automated tests for RoadAssist ML microservice."""

import unittest
from fastapi.testclient import TestClient
import main


class MLServiceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client_cm = TestClient(main.app)
        cls.client = cls.client_cm.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client_cm.__exit__(None, None, None)

    def test_health(self):
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["status"], "ok")
        self.assertIn("models", body)

    def test_recommend_skips_missing_coords(self):
        res = self.client.post(
            "/recommend",
            json={
                "service_type": "fuel",
                "lat": 17.385,
                "lng": 78.4867,
                "providers": [
                    {"id": "missing-coords", "lat": None, "lng": None, "is_available": True, "rating": 5.0, "service_types": ["fuel"]},
                    {"id": "valid-farther", "lat": 17.45, "lng": 78.55, "is_available": True, "rating": 4.2, "total_jobs": 5, "service_types": ["fuel"]},
                    {"id": "valid-closer", "lat": 17.39, "lng": 78.49, "is_available": True, "rating": 4.9, "total_jobs": 30, "service_types": ["fuel"]},
                ],
            },
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["provider_id"], "valid-closer")

    def test_predict_breakdown_zero_temp(self):
        res = self.client.post(
            "/predict-breakdown",
            json={"lat": 17.385, "lng": 78.4867, "hour": 14, "temperature": 0.0, "rainfall": 0.0},
        )
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertIn(body["risk_level"], ["low", "medium", "high", "critical"])

    def test_fuel_demand(self):
        res = self.client.post(
            "/fuel-demand",
            json={"lat": 17.385, "lng": 78.4867, "hour": 18, "day_of_week": 5, "is_holiday": True},
        )
        self.assertEqual(res.status_code, 200)
        self.assertIn(res.json()["demand_level"], ["low", "medium", "high"])

    def test_risk_insights_marked_simulated(self):
        res = self.client.get("/risk-insights")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["is_simulated"])
        self.assertGreaterEqual(len(body["insights"]), 1)


if __name__ == "__main__":
    unittest.main()
