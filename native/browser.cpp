#include "CoastPursuit/Source/CoastPursuit/Private/Pursuit.h"

static FCoastPlan Plan;
extern "C" {
    float target(float Gap, float Separation, float Lane, float Speed, float Side, float Cooldown)
    {
        Plan = PlanPursuit(Gap, Separation, Lane, Speed, Side, Cooldown);
        return Plan.Lane;
    }
    float speed() { return Plan.Speed; }
    int attack() { return Plan.Attack; }
}
