#pragma once
#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"
#include "CoastPursuitLibrary.generated.h"

UCLASS()
class COASTPURSUIT_API UCoastPursuitLibrary : public UBlueprintFunctionLibrary
{
    GENERATED_BODY()

public:
    // Track-space metres, seconds. Positive gap means the target is ahead.
    UFUNCTION(BlueprintPure, Category = "Driving|Coast Pursuit")
    static void PursuitTarget(float Gap, float LateralSeparation, float TargetLane,
        float TargetSpeed, float Side, float Cooldown, float& DesiredLane,
        float& DesiredSpeed, bool& bAttemptingPit);
};
