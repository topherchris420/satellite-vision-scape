#include "CoastPursuitLibrary.h"
#include "Pursuit.h"
#include "Modules/ModuleManager.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, CoastPursuit)

void UCoastPursuitLibrary::PursuitTarget(float Gap, float LateralSeparation, float TargetLane,
    float TargetSpeed, float Side, float Cooldown, float& DesiredLane, float& DesiredSpeed, bool& bAttemptingPit)
{
    const auto Plan = PlanPursuit(Gap, LateralSeparation, TargetLane, TargetSpeed, Side, Cooldown);
    DesiredLane = Plan.Lane;
    DesiredSpeed = Plan.Speed;
    bAttemptingPit = Plan.Attack;
}
